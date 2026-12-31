<!-- Reader: whoever generates the repo-contract video in a text-to-video tool. Goal: paste each field as it stands. Shape: the fields the tool asks for, then four scenes. -->

# repo-contract video script

Each field below fills one input of a text-to-video tool: a script, a style, a language, characters, a voice and
music. The scenes give each one's on-screen text, narration and timing. Every statement names a feature that ships
today. The claims map links each one to the test that holds it.

## Fields

| Field      | Text                                                                                                                              |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Idea       | A careful inspector bee shows how repo-contract turns a repository's checks into one contract that says pass or fail, and why.    |
| Style      | Modern cartoon, bright and clean, with labelled boxes for a repository, its tools, a CI pipeline and a release.                   |
| Language   | English                                                                                                                           |
| Characters | Rue, an inspector bee with a clipboard. Sam, a developer. Ana, who installs Sam's package. Lee, the maintainer who owns releases. |
| Voice      | Warm, clear and unhurried, like a teacher who enjoys the subject.                                                                 |
| Music      | Light, upbeat acoustic loop, low under the voice.                                                                                 |
| Length     | About two minutes: four scenes of about thirty seconds.                                                                           |

## Scene 1: overview

**On screen:** repo-contract: a framework and runtime agnostic core for TypeScript systems.

**Narration:** repo-contract is a framework and runtime agnostic core for TypeScript systems. You list the checks your
repository must pass: tests, lint, types, security, packaging. Each check runs a tool you already use. A policy reads
what the tool printed and decides pass, warn or fail, with the reason. One run gives you a verdict and the evidence
behind it.

**Timing:** 30 seconds. Rue pins a checklist to a repository, and each line lights green or red with a short reason.

## Scene 2: for the people who install the package

**On screen:** The package you install passed the same contract.

**Narration:** Ana installs Sam's package. Before it shipped, a quick-start check packed it and ran the README's first
commands in an empty project. Its types were checked from the package as published. npm audit found no advisory in what
she installs, and a secret scan found no key in the code. A CycloneDX software bill of materials lists what is inside.

**Timing:** 30 seconds. Rue unpacks a box in an empty room, runs the README steps, and stamps "works as written".

## Scene 3: for the developer

**On screen:** One command to start. Every failure says how to fix it.

**Narration:** Sam runs repo-contract init. It reads package.json, finds the tools already installed, and writes the
config and the runner. Each check is a preset to call as it is, or to change with options. When a check fails, the
result names the cause and the next step: a command where one helps, otherwise the guide section. With the
result cache turned on, a check whose inputs did not change can reuse its last result.

**Timing:** 30 seconds. Sam types one command, a config file appears, a red check shows the fix to run, and
after one more run it turns green.

## Scene 4: for the maintainer

**On screen:** Pick a tier. Every exception has an owner and an end date.

**Narration:** Lee picks a tier, from basic to strict, and repo-contract explain lists every setting looser than the
tier. An exception is a record with a reason, an owner and an expiry date. Once it expires, it covers nothing, and the
check fails again. CI reads the run as SARIF, JUnit or a Markdown summary.

**Timing:** 30 seconds. Lee slides a dial from basic to strict, signs a dated exception card, and the card fades when
its date passes.
