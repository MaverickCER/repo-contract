#!/usr/bin/env node
// peer-floors.v2: checks every npm manifest and lockfile in a repo against a pinned OSV snapshot. Self-contained, with
// no dependency, so every package copies it unchanged and holds it to its sha256.
//
// Usage: node peer-floors.v2.cjs <root> <snapshot.json> [--accept <accept.json>] [--skip <dir>[,<dir>...]]
//        node peer-floors.v2.cjs --snapshot <root> <out.json> [--skip <dir>[,<dir>...]]   (network, run by hand)
//        node peer-floors.v2.cjs --names <root> [--skip <dir>[,<dir>...]]   (prints what --snapshot would send)
//        node peer-floors.v2.cjs --selftest <fixtures dir>
//   In any mode:
//   --exclude-scope @a[,@b] and --exclude-name a[,b] add to the built-in lists (FLEET_SCOPES, FLEET_NAMES), which
//       nothing removes. An excluded name is never sent to OSV, never reported missing, and is printed as
//       "not checked (excluded scope)" or "not checked (excluded name)".
//   --include-unproven sends names that no lockfile entry resolves from the public registry. By default they are
//       not sent: --names lists each as "unproven: <name>" for a person to review, and the check prints a spec
//       whose name the snapshot lacks as "not checked (no registry resolution)".
//
// --snapshot reads every name the check will look up (the same walk) from OSV's querybatch, then each advisory in
// full from /v1/vulns/<id>, and writes osv-snapshot.v1 JSON with the read date; it prints the file's sha256. It
// refuses to overwrite. Refresh it at every dependency refresh, and pin the new sha.
//
// It walks <root> for every package.json and package-lock.json, never entering node_modules or .git, nor a --skip
// folder (each skipped folder is printed). For each file:
//   (a) package.json: every range in dependencies, devDependencies, peerDependencies and optionalDependencies is
//       checked: a range that admits any version an advisory affects is a finding. "npm:name@range" checks name.
//       file:, link:, workspace:, git, URL, path and tag specs are printed as "not checked", never passed.
//   (b) package-lock.json: every entry under "packages" (lockfile v2 and v3), transitive included, and every entry
//       under "dependencies" (v1), is checked by its exact resolved version. Linked entries are "not checked".
// An advisory counts when it is not withdrawn and has an "affected" entry for the npm package of that name. Explicit
// "versions" lists are exact versions. SEMVER and ECOSYSTEM ranges are read from introduced, fixed and last_affected
// events. A hit on a range that has an end is a finding: raising the floor clears it. A hit on a range with no end
// (no fixed or last_affected) is "unfixable": no floor clears it. The way out is removing the dependency or an
// accept record (package, id, reason, unreachable), which is printed on every run. An accept record for a fixable
// hit, or one that matches nothing, is a finding too. A name in a manifest or lockfile that the snapshot does not
// list is a finding ("missing"): the snapshot must cover every name.
//
// Ranges follow npm's grammar in a subset: ^ ~ >= > <= < =, exact and partial versions, x, X and *, hyphen ranges
// and ||. A prerelease version satisfies a range only when the same comparator set names a prerelease of the same
// major.minor.patch, as npm does.
//
// Prints one line per skipped folder, not-checked spec, accepted record and finding, every one, then
// "peer floors: M manifests, L lockfiles, R ranges checked, V locked versions checked, N not checked, A accepted,
// F findings". Exit 0 when F is 0, 1 when it is not, 2 when an argument, the snapshot or a file cannot be read.
"use strict"
const fs = require("fs")
const path = require("path")

// ---------------------------------------------------------------- versions
const VERSION = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/

function parseVersion(text) {
  const m = VERSION.exec(String(text).trim())
  if (m === null) return undefined
  return { tuple: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] === undefined ? [] : m[4].split(".") }
}

function comparePre(a, b) {
  if (a.length === 0 && b.length === 0) return 0
  if (a.length === 0) return 1
  if (b.length === 0) return -1
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i >= a.length) return -1
    if (i >= b.length) return 1
    const x = a[i]
    const y = b[i]
    const xn = /^\d+$/.test(x)
    const yn = /^\d+$/.test(y)
    if (xn && yn) {
      const d = Number(x) - Number(y)
      if (d !== 0) return d < 0 ? -1 : 1
    } else if (xn !== yn) {
      return xn ? -1 : 1
    } else if (x !== y) {
      return x < y ? -1 : 1
    }
  }
  return 0
}

function compare(a, b) {
  for (let i = 0; i < 3; i++) if (a.tuple[i] !== b.tuple[i]) return a.tuple[i] < b.tuple[i] ? -1 : 1
  return comparePre(a.pre, b.pre)
}

const sameTuple = (a, b) => a.tuple[0] === b.tuple[0] && a.tuple[1] === b.tuple[1] && a.tuple[2] === b.tuple[2]
const v = (major, minor, patch, pre) => ({ tuple: [major, minor, patch], pre: pre === undefined ? [] : pre })
const ZERO = v(0, 0, 0, ["0"])
const format = (x) => x.tuple.join(".") + (x.pre.length > 0 ? "-" + x.pre.join(".") : "")

// ---------------------------------------------------------------- ranges
// A comparator set is an interval {lo, loIn, hi, hiIn} (hi undefined = no end) plus the prerelease tuples it admits.
const WILD = /^[xX*]$/

function parsePartial(text) {
  const m = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/.exec(
    text,
  )
  if (m === null) return undefined
  const parts = [m[1], m[2], m[3]]
  let known = 0
  for (const p of parts) {
    if (p === undefined || WILD.test(p)) break
    known++
  }
  for (let i = known; i < 3; i++) if (parts[i] !== undefined && !WILD.test(parts[i])) return undefined
  const nums = parts.map((p) => (p === undefined || WILD.test(p) ? 0 : Number(p)))
  return { known, nums, pre: m[4] === undefined || known < 3 ? [] : m[4].split(".") }
}

// The first version above every version that matches the partial (x.y = x.(y+1).0-0).
function nextAfter(p) {
  if (p.known === 1) return v(p.nums[0] + 1, 0, 0, ["0"])
  if (p.known === 2) return v(p.nums[0], p.nums[1] + 1, 0, ["0"])
  return undefined
}

function comparatorBounds(op, p) {
  const base = v(p.nums[0], p.nums[1], p.nums[2], p.pre)
  const low = (x, inc) => ({ lo: x, loIn: inc })
  const high = (x, inc) => ({ hi: x, hiIn: inc })
  if (p.known === 0) {
    if (op === "<" || op === ">") return { empty: true }
    return {}
  }
  switch (op) {
    case "":
    case "=":
      if (p.known === 3) return { ...low(base, true), ...high(base, true) }
      return { ...low(v(p.nums[0], p.nums[1], 0), true), ...high(nextAfter(p), false) }
    case ">=":
      return low(p.known === 3 ? base : v(p.nums[0], p.nums[1], 0), true)
    case ">":
      return p.known === 3 ? low(base, false) : low(nextAfter(p), true)
    case "<":
      return high(p.known === 3 ? base : v(p.nums[0], p.nums[1], 0, ["0"]), false)
    case "<=":
      return p.known === 3 ? high(base, true) : high(nextAfter(p), false)
    case "~": {
      const hi = p.known === 1 ? v(p.nums[0] + 1, 0, 0, ["0"]) : v(p.nums[0], p.nums[1] + 1, 0, ["0"])
      return { ...low(p.known === 3 ? base : v(p.nums[0], p.nums[1], 0), true), ...high(hi, false) }
    }
    case "^": {
      const [a, b, c] = p.nums
      let hi
      if (a > 0 || p.known === 1) hi = v(a + 1, 0, 0, ["0"])
      else if (b > 0 || p.known === 2) hi = v(0, b + 1, 0, ["0"])
      else hi = v(0, 0, c + 1, ["0"])
      return { ...low(p.known === 3 ? base : v(a, b, 0), true), ...high(hi, false) }
    }
    default:
      return undefined
  }
}

function intersectBounds(set, b) {
  if (b.lo !== undefined) {
    const c = set.lo === undefined ? -1 : compare(set.lo, b.lo)
    if (c < 0 || (c === 0 && !b.loIn)) {
      set.lo = b.lo
      set.loIn = b.loIn
    }
  }
  if (b.hi !== undefined) {
    const c = set.hi === undefined ? 1 : compare(set.hi, b.hi)
    if (c > 0 || (c === 0 && !b.hiIn)) {
      set.hi = b.hi
      set.hiIn = b.hiIn
    }
  }
}

// Answers a list of comparator sets, or undefined when the text is not a range this tool reads.
function parseRange(text) {
  const sets = []
  for (const raw of String(text).split("||")) {
    const part = raw.trim()
    const set = { lo: ZERO, loIn: true, hi: undefined, hiIn: false, preTuples: [], empty: false }
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(part)
    const tokens = []
    if (hyphen !== null) {
      tokens.push([">=", hyphen[1]])
      const to = parsePartial(hyphen[2])
      if (to === undefined) return undefined
      if (to.known === 3) tokens.push(["<=", hyphen[2]])
      else if (to.known > 0) tokens.push(["<", format(nextAfter(to))])
    } else if (part !== "") {
      for (const tok of part.replace(/(>=|<=|>|<|=|\^|~)\s+/g, "$1").split(/\s+/)) {
        const m = /^(>=|<=|>|<|=|\^|~>?|)(.*)$/.exec(tok)
        tokens.push([m[1] === "~>" ? "~" : m[1], m[2]])
      }
    }
    for (const [op, body] of tokens) {
      const p = parsePartial(body)
      if (p === undefined) return undefined
      if (p.pre.length > 0) set.preTuples.push(p.nums.slice())
      const b = comparatorBounds(op, p)
      if (b === undefined) return undefined
      if (b.empty) set.empty = true
      intersectBounds(set, b)
    }
    sets.push(set)
  }
  return sets
}

const below = (x, hi, hiIn) => hi === undefined || compare(x, hi) < 0 || (hiIn && compare(x, hi) === 0)
const above = (x, lo, loIn) => compare(x, lo) > 0 || (loIn && compare(x, lo) === 0)

function setAdmits(set, x) {
  if (set.empty) return false
  if (!above(x, set.lo, set.loIn) || !below(x, set.hi, set.hiIn)) return false
  return x.pre.length === 0 || set.preTuples.some((t) => t[0] === x.tuple[0] && t[1] === x.tuple[1] && t[2] === x.tuple[2])
}

const rangeAdmits = (sets, x) => sets.some((s) => setAdmits(s, x))

// The lowest version strictly above x that has no prerelease.
function nextRelease(x, inclusive) {
  if (x.pre.length > 0) return v(x.tuple[0], x.tuple[1], x.tuple[2])
  return inclusive ? x : v(x.tuple[0], x.tuple[1], x.tuple[2] + 1)
}

// Does the comparator set admit a version inside the advisory interval [alo, ahi) (ahiIn: ahi included)?
function setMeets(set, alo, ahi, ahiIn) {
  if (set.empty) return false
  let lo = set.lo
  let loIn = set.loIn
  const c = compare(alo, lo)
  if (c > 0 || (c === 0 && loIn)) {
    lo = alo
    loIn = true
  }
  let hi = set.hi
  let hiIn = set.hiIn
  if (ahi !== undefined) {
    const d = hi === undefined ? 1 : compare(hi, ahi)
    if (d > 0 || (d === 0 && hiIn && !ahiIn)) {
      hi = ahi
      hiIn = ahiIn
    }
  }
  const r = nextRelease(lo, loIn)
  if (below(r, hi, hiIn)) return true
  // Prereleases of a tuple the set names: the interval [t-0, t). It meets [lo, hi) when the overlap is not empty.
  for (const t of set.preTuples) {
    const first = v(t[0], t[1], t[2], ["0"])
    const release = v(t[0], t[1], t[2])
    const c1 = compare(first, lo)
    const L = c1 > 0 ? first : lo
    const LIn = c1 > 0 ? true : c1 === 0 ? loIn : loIn
    const c2 = hi === undefined ? 1 : compare(release, hi)
    const U = c2 < 0 ? release : hi
    const UIn = c2 < 0 ? false : c2 === 0 ? false : hiIn
    const d = compare(L, U)
    if (d < 0 || (d === 0 && LIn && UIn)) return true
  }
  return false
}

// ---------------------------------------------------------------- advisories
// Each interval: {lo, hi, hiIn, open}; open = no end. Explicit versions: a list.
function advisoryShape(record, name) {
  const intervals = []
  const exact = []
  for (const a of Array.isArray(record.affected) ? record.affected : []) {
    const pkg = a && a.package
    if (!pkg || pkg.name !== name || String(pkg.ecosystem).toLowerCase() !== "npm") continue
    for (const text of Array.isArray(a.versions) ? a.versions : []) {
      const x = parseVersion(text)
      if (x !== undefined) exact.push(x)
    }
    for (const r of Array.isArray(a.ranges) ? a.ranges : []) {
      if (r.type !== "SEMVER" && r.type !== "ECOSYSTEM") continue
      let lo
      for (const e of Array.isArray(r.events) ? r.events : []) {
        if (e.introduced !== undefined) {
          lo = e.introduced === "0" ? ZERO : parseVersion(e.introduced)
        } else if (e.fixed !== undefined && lo !== undefined) {
          const hi = parseVersion(e.fixed)
          if (hi !== undefined) intervals.push({ lo, hi, hiIn: false, open: false })
          lo = undefined
        } else if (e.last_affected !== undefined && lo !== undefined) {
          const hi = parseVersion(e.last_affected)
          if (hi !== undefined) intervals.push({ lo, hi, hiIn: true, open: false })
          lo = undefined
        }
      }
      if (lo !== undefined) intervals.push({ lo, hi: undefined, hiIn: false, open: true })
    }
  }
  return { intervals, exact }
}

const inInterval = (x, i) => above(x, i.lo, true) && below(x, i.hi, i.hiIn)

// Answers "fixable", "unfixable" or undefined for a range (sets) or an exact version (x).
function hitOf(shape, sets, x) {
  let hit
  for (const e of shape.exact) {
    if (x !== undefined ? compare(e, x) === 0 : rangeAdmits(sets, e)) hit = hit || "fixable"
  }
  for (const i of shape.intervals) {
    const meets = x !== undefined ? inInterval(x, i) : sets.some((s) => setMeets(s, i.lo, i.hi, i.hiIn))
    if (meets) hit = i.open ? "unfixable" : hit || "fixable"
  }
  return hit
}

// ---------------------------------------------------------------- files
// Names never sent to OSV and never checked; each is printed as not checked. The built-in lists hold the fleet's own
// scope and the fleet's unscoped names already public on the npm registry (each proven 2026-12-26 by a local lockfile
// entry resolved from registry.npmjs.org). An unpublished name needs no entry: no lockfile resolves it from the
// registry, so it is never sent (see REGISTRY). --exclude-scope and --exclude-name only add to these lists: no flag
// removes a built-in entry.
const FLEET_SCOPES = Object.freeze(["@maverickcer"])
const FLEET_NAMES = Object.freeze(["data-cap", "repo-contract"])
const EXCLUDED_SCOPES = [...FLEET_SCOPES]
const EXCLUDED_NAMES = [...FLEET_NAMES]
function exclusionOf(name) {
  if (EXCLUDED_SCOPES.some((scope) => name.startsWith(scope + "/"))) return "excluded scope"
  if (EXCLUDED_NAMES.includes(name)) return "excluded name"
  return undefined
}

// The public registry. A name goes to OSV only when a lockfile entry resolves it from here, unless --include-unproven
// is given: a name with no such entry may be private, so a person reviews it before it is sent.
const REGISTRY = "https://registry.npmjs.org/"
const OPTIONS = { includeUnproven: false }

/** The names some lockfile under root resolves from the public registry. */
function provenNames(root, files) {
  const proven = new Set()
  for (const file of files) {
    if (!file.endsWith("package-lock.json")) continue
    const json = JSON.parse(fs.readFileSync(path.join(root, file), "utf8"))
    for (const { name, entry } of lockEntries(json)) {
      if (entry && typeof entry.resolved === "string" && entry.resolved.startsWith(REGISTRY)) proven.add(name)
    }
  }
  return proven
}

const FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"]

// Answers {name, range} for a spec this tool checks, or {reason} for one it does not.
function readSpec(name, spec) {
  if (typeof spec !== "string") return { reason: "not a string" }
  const s = spec.trim()
  const alias = /^npm:((?:@[^/@\s]+\/)?[^@\s]+)(?:@(.*))?$/.exec(s)
  if (alias !== null) return readSpec(alias[1], alias[2] === undefined ? "*" : alias[2])
  if (/^(file|link|workspace|portal|patch):/.test(s)) return { reason: s.split(":")[0] + ": spec" }
  if (/^(\.{1,2}\/|\/|~\/)/.test(s)) return { reason: "path spec" }
  if (/^(git\+|git:|github:|gitlab:|bitbucket:|https?:)/.test(s) || /^[^@\s/]+\/[^\s]+$/.test(s)) return { reason: "git or URL spec" }
  const sets = parseRange(s === "" ? "*" : s)
  if (sets === undefined) return { reason: "tag or unreadable range" }
  return { name, range: s, sets }
}

function walk(root, skips, out, skipped) {
  const stack = [""]
  while (stack.length > 0) {
    const rel = stack.pop()
    let entries
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true })
    } catch (error) {
      throw new Error("cannot read folder " + (rel || "."))
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const e of entries) {
      const child = rel === "" ? e.name : rel + "/" + e.name
      if (e.isDirectory()) {
        if (e.name === "node_modules" || e.name === ".git") continue
        if (skips.includes(child)) {
          skipped.push(child)
          continue
        }
        stack.push(child)
      } else if (e.isFile() && (e.name === "package.json" || e.name === "package-lock.json")) {
        out.push(child)
      }
    }
  }
  out.sort()
}

function lockEntries(lock) {
  const found = []
  if (lock && typeof lock.packages === "object" && lock.packages !== null) {
    for (const key of Object.keys(lock.packages)) {
      if (key === "") continue
      const entry = lock.packages[key]
      const at = key.lastIndexOf("node_modules/")
      const keyName = at < 0 ? key : key.slice(at + "node_modules/".length)
      const name = entry && typeof entry.name === "string" ? entry.name : keyName
      found.push({ where: key, name, entry })
    }
  } else if (lock && typeof lock.dependencies === "object" && lock.dependencies !== null) {
    const visit = (deps, prefix) => {
      for (const name of Object.keys(deps)) {
        const entry = deps[name]
        found.push({ where: prefix + name, name, entry })
        if (entry && typeof entry.dependencies === "object" && entry.dependencies !== null)
          visit(entry.dependencies, prefix + name + " > ")
      }
    }
    visit(lock.dependencies, "")
  }
  return found
}

// ---------------------------------------------------------------- main
function run(root, snapshot, accepts, skips, print) {
  const records = snapshot.vulns
  const byName = snapshot.byName
  const files = []
  const skipped = []
  walk(root, skips, files, skipped)
  const proven = provenNames(root, files)
  const listed = (name) => Object.prototype.hasOwnProperty.call(byName, name)
  const unsent = (name) => !OPTIONS.includeUnproven && !proven.has(name) && !listed(name)
  const notes = { manifests: 0, locks: 0, ranges: 0, locked: 0, notChecked: 0, accepted: 0, findings: 0 }
  const unfixableHits = new Map()
  for (const s of skipped) print("skipped: " + s)

  const finding = (line) => {
    notes.findings++
    print("finding: " + line)
  }
  const advisories = (name) => {
    if (!Object.prototype.hasOwnProperty.call(byName, name)) return undefined
    return byName[name].map((id) => records[id]).filter((r) => r && !r.withdrawn)
  }
  const report = (file, what, name, label, sets, x) => {
    const list = advisories(name)
    if (list === undefined) {
      finding(file + " " + what + " " + name + ": missing from the snapshot")
      return
    }
    for (const record of list) {
      const hit = hitOf(advisoryShape(record, name), sets, x)
      if (hit === undefined) continue
      const summary = String(record.summary || "").slice(0, 120)
      if (hit === "unfixable") {
        const key = name + " " + record.id
        if (!unfixableHits.has(key)) unfixableHits.set(key, [])
        unfixableHits.get(key).push(file + " " + what + " " + label)
      } else {
        finding(file + " " + what + " " + label + " admits " + record.id + ": " + summary)
      }
    }
  }

  for (const file of files) {
    let json
    try {
      json = JSON.parse(fs.readFileSync(path.join(root, file), "utf8"))
    } catch (error) {
      throw new Error("cannot read " + file)
    }
    if (file.endsWith("package.json")) {
      notes.manifests++
      for (const field of FIELDS) {
        const deps = json[field]
        if (deps === undefined) continue
        if (typeof deps !== "object" || deps === null) throw new Error(file + " " + field + " is not an object")
        for (const name of Object.keys(deps).sort()) {
          const spec = readSpec(name, deps[name])
          if (spec.reason !== undefined) {
            notes.notChecked++
            print("not checked: " + file + " " + field + " " + name + " " + JSON.stringify(deps[name]) + " (" + spec.reason + ")")
            continue
          }
          const why = exclusionOf(spec.name) || (unsent(spec.name) ? "no registry resolution" : undefined)
          if (why !== undefined) {
            notes.notChecked++
            print("not checked: " + file + " " + field + " " + name + " " + JSON.stringify(deps[name]) + " (" + why + ")")
            continue
          }
          notes.ranges++
          report(file, field, spec.name, spec.name + " " + JSON.stringify(spec.range), spec.sets, undefined)
        }
      }
    } else {
      notes.locks++
      for (const { where, name, entry } of lockEntries(json)) {
        if (entry && entry.link === true) {
          notes.notChecked++
          print("not checked: " + file + " lock " + where + " (linked)")
          continue
        }
        if (!where.includes("node_modules/") && json.packages !== undefined) {
          notes.notChecked++
          print("not checked: " + file + " lock " + where + " (local folder)")
          continue
        }
        if (entry && typeof entry.resolved === "string" && /^(file|link):/.test(entry.resolved)) {
          notes.notChecked++
          print("not checked: " + file + " lock " + where + " " + JSON.stringify(entry.resolved) + " (local tarball or folder)")
          continue
        }
        const x = entry ? parseVersion(entry.version) : undefined
        if (x === undefined) {
          notes.notChecked++
          print("not checked: " + file + " lock " + where + " " + JSON.stringify(entry && entry.version) + " (no exact version)")
          continue
        }
        const why = exclusionOf(name) || (unsent(name) ? "no registry resolution" : undefined)
        if (why !== undefined) {
          notes.notChecked++
          print("not checked: " + file + " lock " + where + " " + name + "@" + format(x) + " (" + why + ")")
          continue
        }
        notes.locked++
        report(file, "lock", name, where + " " + name + "@" + format(x), undefined, x)
      }
    }
  }

  const used = new Set()
  for (const [key, where] of unfixableHits) {
    const [name, id] = key.split(" ")
    const record = accepts.find((a) => a.package === name && a.id === id)
    if (record === undefined) {
      for (const w of where) finding("unfixable: " + w + " " + id + " (no fixed version; remove it or record an accept)")
    } else {
      used.add(record)
      notes.accepted++
      print("accepted: " + name + " " + id + ": " + record.reason + "; unreachable: " + record.unreachable + " (" + where.length + " sites)")
    }
  }
  for (const a of accepts) {
    if (used.has(a)) continue
    finding("accept record matches no unfixable hit: " + a.package + " " + a.id + " (fixable or stale; remove it)")
  }
  print(
    "peer floors: " +
      notes.manifests + " manifests, " + notes.locks + " lockfiles, " + notes.ranges + " ranges checked, " +
      notes.locked + " locked versions checked, " + notes.notChecked + " not checked, " + notes.accepted +
      " accepted, " + notes.findings + " findings",
  )
  return notes.findings
}

function readSnapshot(file) {
  let s
  try {
    s = JSON.parse(fs.readFileSync(file, "utf8"))
  } catch (error) {
    throw new Error("cannot read snapshot " + file + ": " + error.message)
  }
  if (!s || s.tool !== "osv-snapshot.v1" || typeof s.vulns !== "object" || typeof s.byName !== "object")
    throw new Error("not an osv-snapshot.v1 file: " + file)
  return s
}

function readAccepts(file) {
  if (file === undefined) return []
  const list = JSON.parse(fs.readFileSync(file, "utf8"))
  if (!Array.isArray(list)) throw new Error("accept file is not a list")
  for (const a of list) {
    for (const k of ["package", "id", "reason", "unreachable"])
      if (!a || typeof a[k] !== "string" || a[k].trim() === "") throw new Error("accept record lacks " + k)
  }
  return list
}

// ---------------------------------------------------------------- selftest
function selftest(dir) {
  let bad = 0
  let checks = 0
  const check = (label, got, want) => {
    checks++
    if (got !== want) {
      bad++
      console.log("selftest FAIL " + label + ": got " + got + ", want " + want)
    }
  }
  const admits = (range, version) => rangeAdmits(parseRange(range), parseVersion(version))
  const cases = [
    ["^1.2.3", "1.2.3", true], ["^1.2.3", "1.9.9", true], ["^1.2.3", "2.0.0", false], ["^1.2.3", "1.2.2", false],
    ["^0.2.3", "0.2.9", true], ["^0.2.3", "0.3.0", false], ["^0.0.3", "0.0.3", true], ["^0.0.3", "0.0.4", false],
    ["~1.2.3", "1.2.9", true], ["~1.2.3", "1.3.0", false], ["~1", "1.9.0", true], ["~1", "2.0.0", false],
    [">=1.170.0 <2.0.0", "1.169.8", false], [">=1.170.0 <2.0.0", "1.170.0", true], [">=1.170.0 <2.0.0", "2.0.0", false],
    [">=1.5.0 <1.6.0", "1.6.1", false], [">=1.5.0 <1.6.0", "1.5.9", true], ["1.x", "1.4.0", true], ["1.x", "2.0.0", false],
    ["*", "9.9.9", true], ["", "0.0.1", true], ["1.2.3", "1.2.3", true], ["1.2.3", "1.2.4", false],
    ["1.2.3 - 2.3.4", "2.3.4", true], ["1.2.3 - 2.3.4", "2.3.5", false], ["1.2 - 2.3", "2.3.9", true], ["1.2 - 2.3", "2.4.0", false],
    ["<1.2", "1.1.9", true], ["<1.2", "1.2.0", false], ["<=1.2", "1.2.9", true], [">1.2", "1.2.9", false], [">1.2", "1.3.0", true],
    ["^1.2.3 || ^3.0.0", "3.1.0", true], ["^1.2.3 || ^3.0.0", "2.1.0", false],
    ["^1.2.3", "1.3.0-beta.1", false], ["^1.2.3-beta.0", "1.2.3-beta.2", true], ["^1.2.3-beta.0", "1.2.4-beta.0", false],
    [">=15.15.4 <16", "15.16.2", true], [">=15.15.4 <16", "16.0.0", false], ["^19.0.0", "19.3.1", true],
  ]
  for (const [range, version, want] of cases) check("admits(" + JSON.stringify(range) + ", " + version + ")", admits(range, version), want)

  const meets = (range, lo, hi) => parseRange(range).some((s) => setMeets(s, parseVersion(lo), hi === undefined ? undefined : parseVersion(hi), false))
  const meetCases = [
    [">=1.170.0 <2.0.0", "1.169.5", "1.169.9", false], ["^1.169.0", "1.169.5", "1.169.9", true], [">=1.169.9", "1.169.5", "1.169.9", false],
    ["1.169.8", "1.169.5", "1.169.9", true], ["^1.0.0", "0.0.0", undefined, true], [">=2.0.0", "1.0.0", "2.0.0", false],
    [">=1.2.0 <1.2.1", "1.2.0", "1.2.1", true], ["^3.0.0", "0.0.0", "3.0.260429-beta", true], [">=3.0.260429-beta", "0.0.0", "3.0.260429-beta", false],
  ]
  for (const [range, lo, hi, want] of meetCases) check("meets(" + JSON.stringify(range) + ", [" + lo + ", " + hi + "))", meets(range, lo, hi), want)

  const specCases = [
    ["a", "file:../x.tgz", "file: spec"], ["a", "link:../x", "link: spec"], ["a", "workspace:*", "workspace: spec"],
    ["a", "github:u/r", "git or URL spec"], ["a", "u/r", "git or URL spec"], ["a", "https://x/y.tgz", "git or URL spec"],
    ["a", "latest", "tag or unreadable range"], ["a", "./x", "path spec"],
  ]
  for (const [name, spec, want] of specCases) check("readSpec(" + JSON.stringify(spec) + ")", readSpec(name, spec).reason, want)
  check("readSpec npm alias name", readSpec("a", "npm:@s/b@^1.0.0").name, "@s/b")
  check("readSpec tilde range", readSpec("a", "~1.2.3").reason, undefined)

  // The TanStack campaign record: every listed version is a hit, the next patch and the floor shared uses are not.
  const record = JSON.parse(fs.readFileSync(path.join(dir, "GHSA-g7cv-rxg3-hmpx.json"), "utf8"))
  let entries = 0
  for (const a of record.affected) {
    const name = a.package.name
    const shape = advisoryShape(record, name)
    for (const text of a.versions || []) {
      entries++
      check(name + "@" + text + " is a hit", hitOf(shape, undefined, parseVersion(text)), "fixable")
    }
    for (const r of a.ranges || []) {
      const fixed = r.events.find((e) => e.fixed !== undefined)
      check(name + "@" + fixed.fixed + " (fixed) is clear", hitOf(shape, undefined, parseVersion(fixed.fixed)), undefined)
      check(name + " range >=" + fixed.fixed + " is clear", hitOf(shape, parseRange(">=" + fixed.fixed), undefined), undefined)
    }
  }
  check("GHSA-g7cv-rxg3-hmpx affected entries", record.affected.length, 84)
  check("GHSA-g7cv-rxg3-hmpx listed versions", entries, 84)
  const shape = { intervals: [{ lo: ZERO, hi: undefined, hiIn: false, open: true }], exact: [] }
  check("open interval is unfixable", hitOf(shape, parseRange("^1.0.0"), undefined), "unfixable")
  const mal = { intervals: [], exact: [parseVersion("1.169.5"), parseVersion("1.169.8")] }
  check("MAL exact version listed", hitOf(mal, undefined, parseVersion("1.169.8")), "fixable")
  check("MAL range excluding it passes", hitOf(mal, parseRange(">=1.170.0 <2.0.0"), undefined), undefined)
  check("MAL range admitting it fails", hitOf(mal, parseRange("^1.169.0"), undefined), "fixable")
  const malRecord = { id: "MAL-0", affected: [{ package: { name: "p", ecosystem: "npm" }, versions: ["1.169.5", "1.169.8"] }] }
  check("versions-only record: listed version", hitOf(advisoryShape(malRecord, "p"), undefined, parseVersion("1.169.5")), "fixable")
  check("versions-only record: other version", hitOf(advisoryShape(malRecord, "p"), undefined, parseVersion("1.169.6")), undefined)
  check("versions-only record: other package", hitOf(advisoryShape(malRecord, "q"), undefined, parseVersion("1.169.5")), undefined)
  const openRecord = { id: "GHSA-0", affected: [{ package: { name: "p", ecosystem: "npm" }, ranges: [{ type: "SEMVER", events: [{ introduced: "0" }] }] }] }
  check("record with no fixed version is unfixable", hitOf(advisoryShape(openRecord, "p"), parseRange("^2.0.0"), undefined), "unfixable")
  const lastRecord = { id: "GHSA-1", affected: [{ package: { name: "p", ecosystem: "npm" }, ranges: [{ type: "ECOSYSTEM", events: [{ introduced: "1.0.0" }, { last_affected: "1.2.0" }] }] }] }
  check("last_affected is included", hitOf(advisoryShape(lastRecord, "p"), undefined, parseVersion("1.2.0")), "fixable")
  check("after last_affected is clear", hitOf(advisoryShape(lastRecord, "p"), undefined, parseVersion("1.2.1")), undefined)

  // Exclusions: the built-in lists hold with no flag, the body refuses every excluded name, and the names a
  // snapshot would send leave out excluded and unproven names.
  check("built-in scope excludes @maverickcer/example", exclusionOf("@maverickcer/example"), "excluded scope")
  for (const name of ["data-cap", "repo-contract"]) check("built-in name excludes " + name, exclusionOf(name), "excluded name")
  check("left-pad is not excluded", exclusionOf("left-pad"), undefined)
  const refuses = (name) => {
    try {
      querybatchBody([{ name, page: undefined }])
      return "sent"
    } catch (error) {
      return error.message
    }
  }
  check("body refuses data-cap", refuses("data-cap"), "refusing to send data-cap (excluded name)")
  check("body refuses @maverickcer/example", refuses("@maverickcer/example"), "refusing to send @maverickcer/example (excluded scope)")
  check("body keeps left-pad", JSON.stringify(querybatchBody([{ name: "left-pad", page: undefined }])), '{"queries":[{"package":{"name":"left-pad","ecosystem":"npm"}}]}')
  const plant = fs.mkdtempSync(path.join(require("os").tmpdir(), "peer-floors-selftest-"))
  try {
    fs.writeFileSync(path.join(plant, "package.json"), JSON.stringify({ dependencies: { "left-pad": "^1.3.0", "data-cap": "^0.10.0", "expo-audio": "^1.0.0", "@maverickcer/example": "^0.1.0" } }))
    fs.writeFileSync(path.join(plant, "package-lock.json"), JSON.stringify({ lockfileVersion: 3, packages: {
      "": { name: "plant" },
      "node_modules/left-pad": { version: "1.3.0", resolved: REGISTRY + "left-pad/-/left-pad-1.3.0.tgz" },
      "node_modules/data-cap": { version: "0.10.2", resolved: REGISTRY + "data-cap/-/data-cap-0.10.2.tgz" },
      "node_modules/@maverickcer/example": { version: "0.1.0", resolved: REGISTRY + "@maverickcer/example/-/example-0.1.0.tgz" },
      "node_modules/@typescript/typescript6": { version: "6.0.0" },
    } }))
    const plain = namesOf(plant, [])
    check("names: sends only proven, unexcluded names", JSON.stringify(plain.send), '["left-pad"]')
    check("names: unproven listed apart", JSON.stringify(plain.unproven), '["@typescript/typescript6","expo-audio"]')
    OPTIONS.includeUnproven = true
    const all = namesOf(plant, [])
    OPTIONS.includeUnproven = false
    check("names with --include-unproven: still no excluded name", JSON.stringify(all.send), '["@typescript/typescript6","expo-audio","left-pad"]')
    const lines = []
    const found = run(plant, { vulns: {}, byName: { "left-pad": [] } }, [], [], (line) => lines.push(line))
    check("check: excluded and unproven names are not checked, never missing", found, 0)
    check("check: data-cap printed as excluded name", lines.includes('not checked: package.json dependencies data-cap "^0.10.0" (excluded name)'), true)
    check("check: expo-audio printed as no registry resolution", lines.includes('not checked: package.json dependencies expo-audio "^1.0.0" (no registry resolution)'), true)
    check("check: typescript6 lock entry printed as no registry resolution", lines.includes("not checked: package-lock.json lock node_modules/@typescript/typescript6 @typescript/typescript6@6.0.0 (no registry resolution)"), true)
  } finally {
    fs.rmSync(plant, { recursive: true, force: true })
  }

  console.log("selftest: " + checks + " checks, " + entries + " campaign versions, " + bad + " failures")
  return bad === 0 ? 0 : 1
}

// ---------------------------------------------------------------- snapshot (network, run by hand)
// Every name the check will look up: checked manifest specs and lockfile entries that are not local, less every
// excluded name. `send` holds the names proven to come from the public registry (all of them with
// --include-unproven); `unproven` holds the rest, which are not sent.
function namesOf(root, skips) {
  const files = []
  walk(root, skips, files, [])
  const proven = provenNames(root, files)
  const names = new Set()
  for (const file of files) {
    const json = JSON.parse(fs.readFileSync(path.join(root, file), "utf8"))
    if (file.endsWith("package.json")) {
      for (const field of FIELDS) {
        const deps = json[field]
        if (typeof deps !== "object" || deps === null) continue
        for (const name of Object.keys(deps)) {
          const spec = readSpec(name, deps[name])
          if (spec.reason === undefined) names.add(spec.name)
        }
      }
    } else {
      for (const { where, name, entry } of lockEntries(json)) {
        if (entry && entry.link === true) continue
        if (!where.includes("node_modules/") && json.packages !== undefined) continue
        if (entry && typeof entry.resolved === "string" && /^(file|link):/.test(entry.resolved)) continue
        names.add(name)
      }
    }
  }
  const kept = [...names].filter((name) => exclusionOf(name) === undefined).sort()
  const sendable = (name) => OPTIONS.includeUnproven || proven.has(name)
  return { send: kept.filter(sendable), unproven: kept.filter((name) => !sendable(name)) }
}

/** The querybatch body for a chunk; it refuses an excluded name, so none can reach OSV whatever the caller passed. */
function querybatchBody(chunk) {
  for (const q of chunk) {
    const why = exclusionOf(q.name)
    if (why !== undefined) throw new Error("refusing to send " + q.name + " (" + why + ")")
  }
  return { queries: chunk.map((q) => ({ package: { name: q.name, ecosystem: "npm" }, page_token: q.page })) }
}

async function osvJson(url, body) {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, {
      method: body === undefined ? "GET" : "POST",
      headers: { "content-type": "application/json", "user-agent": "peer-floors-snapshot" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (response.ok) return response.json()
    if (attempt >= 4 || (response.status < 500 && response.status !== 429)) throw new Error(url + " answered " + response.status)
    await new Promise((resolve) => setTimeout(resolve, 1000 * attempt))
  }
}

async function snapshot(root, out, skips) {
  if (fs.existsSync(out)) throw new Error("refusing: " + out + " exists")
  const names = namesOf(root, skips).send
  const byName = {}
  for (const name of names) byName[name] = new Set()
  let pending = names.map((name) => ({ name, page: undefined }))
  while (pending.length > 0) {
    const chunk = pending.slice(0, 1000)
    pending = pending.slice(1000)
    const answer = await osvJson("https://api.osv.dev/v1/querybatch", querybatchBody(chunk))
    const results = Array.isArray(answer.results) ? answer.results : []
    if (results.length !== chunk.length) throw new Error("querybatch answered " + results.length + " results for " + chunk.length + " queries")
    results.forEach((result, i) => {
      for (const vuln of Array.isArray(result.vulns) ? result.vulns : []) byName[chunk[i].name].add(vuln.id)
      if (result.next_page_token) pending.push({ name: chunk[i].name, page: result.next_page_token })
    })
  }
  const ids = [...new Set(Object.values(byName).flatMap((s) => [...s]))].sort()
  const vulns = {}
  for (let i = 0; i < ids.length; i += 8) {
    const batch = ids.slice(i, i + 8)
    const records = await Promise.all(batch.map((id) => osvJson("https://api.osv.dev/v1/vulns/" + encodeURIComponent(id))))
    batch.forEach((id, j) => {
      vulns[id] = records[j]
    })
  }
  const sorted = {}
  for (const name of names) sorted[name] = [...byName[name]].sort()
  const text =
    JSON.stringify(
      { tool: "osv-snapshot.v1", read: new Date().toISOString().slice(0, 10), source: "https://api.osv.dev/v1/querybatch and /v1/vulns", names: names.length, byName: sorted, vulns },
      null,
      1,
    ) + "\n"
  fs.writeFileSync(out, text, { flag: "wx" })
  const sha = require("crypto").createHash("sha256").update(text).digest("hex")
  console.log("snapshot: " + names.length + " names, " + ids.length + " advisories, read " + new Date().toISOString().slice(0, 10) + ", sha256 " + sha)
}

// ---------------------------------------------------------------- cli
const args = process.argv.slice(2)
const scopeAt = args.indexOf("--exclude-scope")
if (scopeAt >= 0) {
  const list = String(args[scopeAt + 1] || "").split(",").filter((s) => s !== "")
  if (list.length === 0 || list.some((s) => !/^@[a-z0-9][a-z0-9._-]*$/.test(s))) {
    console.error("peer-floors: --exclude-scope takes @scope[,@scope...]")
    process.exit(2)
  }
  EXCLUDED_SCOPES.push(...list)
  args.splice(scopeAt, 2)
}
const nameAt = args.indexOf("--exclude-name")
if (nameAt >= 0) {
  const list = String(args[nameAt + 1] || "").split(",").filter((s) => s !== "")
  if (list.length === 0 || list.some((s) => !/^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(s))) {
    console.error("peer-floors: --exclude-name takes name[,name...]")
    process.exit(2)
  }
  EXCLUDED_NAMES.push(...list)
  args.splice(nameAt, 2)
}
const unprovenAt = args.indexOf("--include-unproven")
if (unprovenAt >= 0) {
  OPTIONS.includeUnproven = true
  args.splice(unprovenAt, 1)
}
if (args[0] === "--names") {
  const skipAt = args.indexOf("--skip")
  const rest = skipAt < 0 ? args.slice(1) : args.slice(1, skipAt)
  const skipList = skipAt < 0 ? [] : String(args[skipAt + 1] || "").split(",").filter((s) => s !== "")
  if (rest.length !== 1) {
    console.error("usage: peer-floors.v2.cjs --names <root> [--skip <dir>[,<dir>...]]")
    process.exit(2)
  }
  try {
    const { send, unproven } = namesOf(rest[0], skipList)
    for (const name of send) console.log(name)
    if (unproven.length > 0) {
      console.log("# no registry resolution: not sent unless --include-unproven; review each name before sending")
      for (const name of unproven) console.log("unproven: " + name)
    }
    process.exit(0)
  } catch (error) {
    console.error("peer-floors: " + error.message)
    process.exit(2)
  }
} else if (args[0] === "--snapshot") {
  const skipAt = args.indexOf("--skip")
  const rest = skipAt < 0 ? args.slice(1) : args.slice(1, skipAt)
  const skipList = skipAt < 0 ? [] : String(args[skipAt + 1] || "").split(",").filter((s) => s !== "")
  if (rest.length !== 2) {
    console.error("usage: peer-floors.v2.cjs --snapshot <root> <out.json> [--skip <dir>[,<dir>...]]")
    process.exit(2)
  }
  snapshot(rest[0], rest[1], skipList).then(
    () => process.exit(0),
    (error) => {
      console.error("peer-floors: " + error.message)
      process.exit(2)
    },
  )
} else if (args[0] === "--selftest") {
  if (args.length !== 2) {
    console.error("usage: peer-floors.v2.cjs --selftest <fixtures dir>")
    process.exit(2)
  }
  try {
    process.exit(selftest(args[1]))
  } catch (error) {
    console.error("peer-floors: " + error.message)
    process.exit(2)
  }
} else {
  let acceptFile
  let skips = []
  const positional = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--accept") acceptFile = args[++i]
    else if (args[i] === "--skip") skips = String(args[++i] || "").split(",").filter((s) => s !== "")
    else positional.push(args[i])
  }
  if (positional.length !== 2 || (args.includes("--accept") && acceptFile === undefined)) {
    console.error("usage: peer-floors.v2.cjs <root> <snapshot.json> [--accept <accept.json>] [--skip <dir>[,<dir>...]]")
    process.exit(2)
  }
  let findings
  try {
    findings = run(positional[0], readSnapshot(positional[1]), readAccepts(acceptFile), skips, (line) => console.log(line))
  } catch (error) {
    console.error("peer-floors: " + error.message)
    process.exit(2)
  }
  process.exit(findings === 0 ? 0 : 1)
}
