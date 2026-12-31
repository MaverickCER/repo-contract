// The one way a test pollutes a prototype. A test that asserts while a prototype is polluted can fail inside the test
// runner instead of the code under test, and a throw before the cleanup leaves the pollution for every later test. So
// `runWithPollutedPrototype` puts every member back before it answers, and the test asserts on the outcome it answers.
// The package's pollution meta test (fleet template: prototype-pollution-sites.test.ts) finds every other prototype
// write in the scanned files. This file is a fleet copy (pollution v6): copy it byte for byte, never edit it.

/** What `run` did while the prototypes were polluted: the value it answered, or what it threw or rejected with. */
export type PollutedOutcome<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: unknown }

/** One member to define, as `[key, descriptor]`; a descriptor of `undefined` removes the member while `run` runs. */
export type PollutedMember = readonly [PropertyKey, PropertyDescriptor | undefined]

/**
 * Members to define; each descriptor goes to `Reflect.defineProperty` as given. A descriptor of `undefined` removes
 * the member while `run` runs, as when another library deleted `hasOwnProperty`.
 */
export type PollutedMembers = readonly PollutedMember[]

/** Members on a prototype other than Object.prototype, such as `String.prototype` or `Function.prototype`. */
export interface PollutedTarget {
  readonly target: object
  readonly members: PollutedMembers
}

/** Members on Object.prototype, or on one or more other targets. */
export type PollutionPlan = PollutedMembers | PollutedTarget | readonly PollutedTarget[]

/**
 * Members that put each value on a prototype as a plain assignment would: writable, enumerable and configurable.
 * @param values - The keys, names or symbols, and the values to put there.
 * @returns The members, in the order `Reflect.ownKeys` lists them: integer keys first, ascending, then the other
 *   names as `values` lists them, then symbols.
 * @example
 * runWithPollutedPrototype(createAssignedMembers({ paths: ["attacker"] }), () => createCheck())
 */
export function createAssignedMembers(
  values: Readonly<Record<PropertyKey, unknown>>,
): PollutedMembers {
  return Reflect.ownKeys(values).map((key) => [
    key,
    {
      value: Reflect.get(values, key),
      writable: true,
      enumerable: true,
      configurable: true,
    },
  ])
}

/**
 * One member on Object.prototype, writable and configurable but hidden from `for...in` and spreads.
 * @param key - The member's name.
 * @param value - What every object without its own `key` then reads.
 * @returns The plan for Object.prototype.
 * @example
 * runWithPollutedPrototype(createHiddenMembers("code", "ENOENT"), () => getIsAbsent(new Error("x")))
 */
export function createHiddenMembers(key: PropertyKey, value: unknown): PollutedMembers {
  return [[key, { value, writable: true, configurable: true }]]
}

/**
 * The WebCrypto optional members, each set as a plain assignment would, to a value that weakens or breaks a call that
 * leaves it out. Node 22.0.0, 22.23.2 and 24.0.0 read them through the prototype even from a null-prototype
 * dictionary: a polluted `tagLength` gives 32-bit AES-GCM tags, a polluted `additionalData` fails a decrypt that left
 * it out or undefined, and a polluted `length` changes an HMAC key (handoffs/webcrypto-optional-members-v2, SHA256SUMS
 * c40105b3). The `saltLength`, `namedCurve` and `hash` values are the weakest each member takes, not probed. Run a
 * package's WebCrypto outcome tests under these: a call is safe only when it sets every member itself.
 * @returns New members on each call, so no test shares the `additionalData` bytes with another.
 * @example
 * runWithPollutedPrototype(createWebCryptoMembers(), () => encrypt(key, data))
 */
export function createWebCryptoMembers(): PollutedMembers {
  return createAssignedMembers({
    length: 8,
    tagLength: 32,
    additionalData: new Uint8Array([1]),
    saltLength: 0,
    namedCurve: "P-256",
    hash: "SHA-1",
  })
}

/**
 * True when `entry` names a target with its members, not a single `[key, descriptor]` pair. An own field only: `in`
 * would read the prototype chain, which a plan built while another test's pollution remained could reach. Read through
 * `Object.getOwnPropertyDescriptor`, a static no prototype write can replace, rather than ES2022's `Object.hasOwn`.
 */
function getIsTarget(
  entry: PollutedTarget | PollutedMember | PollutionPlan,
): entry is PollutedTarget {
  return Object.getOwnPropertyDescriptor(entry, "target") !== undefined
}

/** The plan as a list of targets with their members; a bare pair belongs to Object.prototype. */
function listTargets(plan: PollutionPlan): readonly PollutedTarget[] {
  if (getIsTarget(plan)) return [plan]
  const targets: PollutedTarget[] = []
  for (const entry of plan) {
    targets.push(getIsTarget(entry) ? entry : { target: Object.prototype, members: [entry] })
  }
  return targets
}

/** One member as it was before the run: its descriptor, or undefined when the target did not hold it. */
interface Held {
  readonly target: object
  readonly key: PropertyKey
  readonly before: PropertyDescriptor | undefined
}

/** One member to define: the descriptor to give it, or undefined to remove it, and how it was before. */
interface Step extends Held {
  readonly descriptor: PropertyDescriptor | undefined
}

/**
 * A copy of `descriptor` with no prototype. A descriptor is read field by field, and a field it leaves out, such as
 * `get` on a data descriptor, would otherwise be read from Object.prototype, which the run may have polluted.
 */
function copyWithoutPrototype(
  descriptor: PropertyDescriptor | undefined,
): PropertyDescriptor | undefined {
  if (descriptor === undefined) return undefined
  const copy: PropertyDescriptor = { ...descriptor }
  Reflect.setPrototypeOf(copy, null)
  return copy
}

// Read when this module loads, so comparing descriptor fields while the prototypes are polluted calls nothing a run
// may have replaced. `Object.is` tells NaN from NaN as equal and +0 from -0 as different, as a descriptor holds them.
const IS: (left: unknown, right: unknown) => boolean = Object.is

/**
 * Puts each member back as it was, last first, and answers the names of the ones that did not come back, as one text,
 * empty when all did. It runs while the prototypes are still polluted, so it walks by index, reads plain fields and
 * writes no list: an iterator or a destructured array would look up `next` or `return`, and writing a list's index
 * or calling its `push` or `join` would go through an Array.prototype a polluted plan may hold.
 */
function restoreMembers(held: readonly Held[], count: number): string {
  let left = ""
  for (let at = count - 1; at >= 0; at--) {
    const one = held[at]
    if (one === undefined) continue
    const target = one.target
    const key = one.key
    const before = one.before
    if (before === undefined) Reflect.deleteProperty(target, key)
    else Reflect.defineProperty(target, key, before)
    const now = Reflect.getOwnPropertyDescriptor(target, key)
    // A fresh descriptor inherits from Object.prototype, so it loses its prototype before any field is read.
    if (now !== undefined) Reflect.setPrototypeOf(now, null)
    const same =
      before === undefined
        ? now === undefined
        : now !== undefined &&
          IS(now.value, before.value) &&
          now.get === before.get &&
          now.set === before.set &&
          now.writable === before.writable &&
          now.enumerable === before.enumerable &&
          now.configurable === before.configurable
    if (!same) left = left === "" ? String(key) : `${left}, ${String(key)}`
  }
  return left
}

/** What failed before the members were put back: the run's throw or rejection, or a member that could not be set. */
interface Failure {
  readonly error: unknown
}

/**
 * The error for members that did not come back, named in `left`. When something failed first, its error is the
 * `cause`, so a test sees both.
 */
function restoreError(left: string, failure?: Failure): Error {
  const message = `A prototype still holds ${left}: the run left it so it could not be put back.`
  const error = new Error(message)
  // Defined as the engine defines `cause` (own, not enumerable), without the ES2022 constructor option, so the copy
  // also compiles in a repository whose `lib` stops at ES2020.
  if (failure !== undefined) {
    Object.defineProperty(error, "cause", {
      value: failure.error,
      writable: true,
      configurable: true,
    })
  }
  return error
}

/** Throws when a member did not come back, with what failed first as the `cause`. */
function checkRestored(left: string, failure?: Failure): void {
  if (left !== "") throw restoreError(left, failure)
}

// Read when this module loads, so telling and following a promise reads nothing a run may have polluted: `instanceof`
// would look up Symbol.hasInstance through Function.prototype, and `answer.then` reads `then` from the answer.
const PROMISE_PROTOTYPE: object = Promise.prototype
const PROMISE: object = Promise
const THEN: unknown = Reflect.get(Promise.prototype, "then")
// The longest prototype chain followed when telling a promise, so a cycle of proxies cannot hold the walk.
const PROTOTYPE_STEPS = 100

/** True when `value` is a native promise or an instance of a subclass, read through Reflect only. */
function getIsPromise<T>(value: T | Promise<T>): value is Promise<T> {
  if ((typeof value !== "object" && typeof value !== "function") || value === null) return false
  let link: object | null = Reflect.getPrototypeOf(value)
  for (let step = 0; step < PROTOTYPE_STEPS && link !== null; step++) {
    if (link === PROMISE_PROTOTYPE) return true
    link = Reflect.getPrototypeOf(link)
  }
  return false
}

/**
 * Follows `answer` with the `then` read at load, and answers the outcome once every member is back.
 * @param answer - The promise `run` answered.
 * @param steps - Every member to define.
 * @param count - How many of them were applied.
 * @returns The outcome, settled after every member is back.
 */
function settle<T>(
  answer: Promise<T>,
  steps: readonly Step[],
  count: number,
): Promise<PollutedOutcome<T>> {
  return new Promise<PollutedOutcome<T>>((resolve, reject) => {
    const finish = (outcome: PollutedOutcome<T>): void => {
      const left = restoreMembers(steps, count)
      if (left === "") resolve(outcome)
      else reject(restoreError(left, outcome.ok ? undefined : { error: outcome.error }))
    }
    if (typeof THEN !== "function") {
      finish({
        ok: false,
        error: new Error("Promise.prototype.then is not a function."),
      })
      return
    }
    Reflect.apply(THEN, answer, [
      (value: T) => {
        finish({ ok: true, value })
      },
      (error: unknown) => {
        finish({ ok: false, error })
      },
    ])
  })
}

/**
 * Runs `run` with each member defined on its prototype, then puts every member back as it was, whatever `run` did,
 * before answering. A member the prototype already held, such as `toString`, is replaced and its own descriptor is
 * restored; a new one is removed. When `run` answers a native promise, the members stay until it settles and the
 * answer is a promise; any other answer is never awaited, so a polluted `then` cannot change it.
 * @param plan - Members on Object.prototype, as `[key, descriptor]` pairs, or `{ target, members }` for another
 *   prototype, or a list of those.
 * @param run - The code under test. Return what the test checks; assert only after this answers.
 * @returns `{ ok: true, value }`, or `{ ok: false, error }` when `run` threw or rejected.
 * @throws {Error} when a member could not be defined (nothing is run), when the plan names Promise.prototype's
 *   `constructor` or `Promise[Symbol.species]` (nothing is run), or when a member did not come back; that error's
 *   `cause` is what `run` threw, or the define that failed, when there was one.
 * @example
 * const outcome = runWithPollutedPrototype(createHiddenMembers("code", "ENOENT"), () => getIsAbsent(new Error("x")))
 * expect(outcome).toEqual({ ok: true, value: false })
 */
export function runWithPollutedPrototype<T>(
  plan: PollutionPlan,
  run: () => Promise<T>,
): Promise<PollutedOutcome<T>>
export function runWithPollutedPrototype<T>(plan: PollutionPlan, run: () => T): PollutedOutcome<T>
export function runWithPollutedPrototype<T>(
  plan: PollutionPlan,
  run: () => T | Promise<T>,
): PollutedOutcome<T> | Promise<PollutedOutcome<T>> {
  // Everything is read, and every descriptor copied without a prototype, before anything is defined. The define loop
  // then walks by index and reads plain fields, for the reason restoreMembers gives.
  const steps: Step[] = []
  for (const { target, members } of listTargets(plan)) {
    for (const [key, descriptor] of members) {
      const copy = copyWithoutPrototype(descriptor)
      const before = copyWithoutPrototype(Reflect.getOwnPropertyDescriptor(target, key))
      // A member left non-configurable could never be put back, and would stay for every later test. A descriptor that
      // leaves `configurable` out keeps the member's own, and a member the target did not hold gets false.
      if (copy !== undefined && (copy.configurable ?? before?.configurable) !== true) {
        throw new Error(
          `${String(key)} could not be put back: give its descriptor configurable: true.`,
        )
      }
      // The helper waits for a promise through `then`, which builds its result with the constructor these name. Another
      // one could keep the answer from settling, and the members would then never come back.
      if (
        (target === PROMISE_PROTOTYPE && key === "constructor") ||
        (target === PROMISE && key === Symbol.species)
      ) {
        throw new Error(
          `${String(key)} on Promise decides how the helper waits for the run: test it without the helper.`,
        )
      }
      steps.push({ target, key, descriptor: copy, before })
    }
  }
  // How many steps were applied; a counter, since writing an index of a list could meet a polluted Array.prototype.
  let defined = 0
  try {
    for (let at = 0; at < steps.length; at++) {
      const step = steps[at]
      if (step === undefined) continue
      defined = at + 1
      const done =
        step.descriptor === undefined
          ? Reflect.deleteProperty(step.target, step.key)
          : Reflect.defineProperty(step.target, step.key, step.descriptor)
      if (!done) {
        throw new Error(
          `Cannot ${step.descriptor === undefined ? "remove" : "define"} ${String(step.key)} on that prototype.`,
        )
      }
    }
  } catch (error) {
    // Nothing has run: put back what was defined and let the setup mistake through.
    checkRestored(restoreMembers(steps, defined), { error })
    throw error
  }
  let answer: T | Promise<T>
  try {
    answer = run()
  } catch (error) {
    checkRestored(restoreMembers(steps, defined), { error })
    return { ok: false, error }
  }
  if (getIsPromise(answer)) return settle(answer, steps, defined)
  checkRestored(restoreMembers(steps, defined))
  return { ok: true, value: answer }
}
