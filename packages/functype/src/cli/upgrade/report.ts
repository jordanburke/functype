/**
 * `functype upgrade --from <version>`: the changes since a version, and the lines that each may affect. It
 * reads source files as text and changes nothing.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative, resolve, sep } from "node:path"

import { List } from "@/list"
import { Option } from "@/option"
import { Try } from "@/try"

import { VERSION } from "../data"
import type { Change } from "./changes"
import { CHANGES, GUIDE_URL } from "./changes"

export type Place = { readonly file: string; readonly line: number; readonly text: string }

export type ChangeReport = {
  readonly since: string
  readonly title: string
  readonly fix: string
  /** `tsc` reports this change, so there was no search. */
  readonly compilerReports: boolean
  /** Lines in files that import functype come first. */
  readonly places: ReadonlyArray<Place>
}

export type UpgradeReport = {
  readonly directory: string
  readonly from: string
  readonly to: string
  readonly filesRead: number
  readonly changes: ReadonlyArray<ChangeReport>
}

/** `2`, `2.3` and `v2.3.1` as `[major, minor, patch]`, or None for anything else. */
const parts = (version: string): Option<ReadonlyArray<number>> =>
  Option(/^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/.exec(version)).map((match) =>
    match.slice(1, 4).map((part: string | undefined) => Number(part ?? 0)),
  )

/** The version in full, `2.3` as `2.3.0`, or None when it isn't one. */
export const parseVersion = (version: string): Option<string> => parts(version).map((numbers) => numbers.join("."))

export const isAfter = (version: string, other: string): boolean => {
  const [a, b] = [version, other].map((one) => parts(one).getOrElse(() => [0, 0, 0]))
  const differs = [0, 1, 2].find((i) => a?.[i] !== b?.[i])
  return differs !== undefined && (a?.[differs] ?? 0) > (b?.[differs] ?? 0)
}

const SKIPPED = ["node_modules", "dist", "build", "coverage"]

export const isDirectory = (path: string): boolean => Try(() => statSync(path).isDirectory()).getOrElse(() => false)

/** TypeScript and JavaScript under `directory`, without build output. At a monorepo's root, that is every package. */
const filesUnder = (directory: string): ReadonlyArray<string> =>
  Try(() => readdirSync(directory, { withFileTypes: true })).fold(
    () => [],
    (entries) =>
      entries.flatMap((entry) => {
        const path = join(directory, entry.name)
        if (entry.isFile()) return /(?<!\.d)\.[cm]?[jt]sx?$/.test(entry.name) ? [path] : []
        const isSkipped = !entry.isDirectory() || entry.name.startsWith(".") || SKIPPED.includes(entry.name)
        return isSkipped ? [] : filesUnder(path)
      }),
  )

type Source = { readonly file: string; readonly lines: ReadonlyArray<string>; readonly importsFunctype: boolean }

const readSource = (directory: string, path: string): Source => {
  const text = Try(() => readFileSync(path, "utf8")).getOrElse(() => "")
  return {
    file: relative(directory, path).split(sep).join("/"),
    lines: text.split(/\r?\n/),
    importsFunctype: /["']functype(?:[/-][^"']*)?["']/.test(text),
  }
}

const COMMENT = /^\s*(?:\/\/|\/?\*)/

const placesIn = (sources: ReadonlyArray<Source>, search: RegExp): ReadonlyArray<Place> =>
  sources.flatMap(({ file, lines }) =>
    lines.flatMap((text, i) =>
      search.test(text) && !COMMENT.test(text) ? [{ file, line: i + 1, text: text.trim() }] : [],
    ),
  )

export const report = (
  target: string,
  from: string,
  to: string = VERSION,
  changes: ReadonlyArray<Change> = CHANGES,
): UpgradeReport => {
  const directory = resolve(target)
  const read = filesUnder(directory).map((path) => readSource(directory, path))
  const sources = [...read.filter((one) => one.importsFunctype), ...read.filter((one) => !one.importsFunctype)]
  return {
    directory,
    from,
    to,
    filesRead: sources.length,
    changes: changes
      .filter(({ since }) => isAfter(since, from) && !isAfter(since, to))
      .map(({ since, title, fix, search }) => ({
        since,
        title,
        fix,
        compilerReports: search === undefined,
        places: search === undefined ? [] : placesIn(sources, search),
      })),
  }
}

/** How many places to print for a change. `--json` has them all. */
const SHOWN = 5
const WIDTH = 100

const formatChange = ({ since, title, fix, places }: ChangeReport): ReadonlyArray<string> => [
  `${since}  ${title}`,
  `       Fix: ${fix}`,
  ...places
    .slice(0, SHOWN)
    .map(
      ({ file, line, text }) => `       ${file}:${line}  ${text.length > WIDTH ? `${text.slice(0, WIDTH)}…` : text}`,
    ),
  ...(places.length > SHOWN ? [`       and ${places.length - SHOWN} more; --json lists them all`] : []),
  "",
]

const section = (heading: string, changes: ReadonlyArray<ChangeReport>): ReadonlyArray<string> =>
  changes.length === 0 ? [] : [heading, "", ...changes.flatMap(formatChange)]

export const formatReport = ({ directory, from, to, filesRead, changes }: UpgradeReport): string => {
  const title = `functype upgrade: ${from} to ${to}, ${directory}`
  if (!isAfter(to, from))
    return [title, "", `This functype is ${to}. Upgrade it first, then run this with the version you had.`].join("\n")
  if (changes.length === 0) return [title, "", "Nothing since that version needs a change."].join("\n")
  const silent = changes.filter(({ compilerReports }) => !compilerReports)
  const clear = List(silent.filter(({ places }) => places.length === 0))
  const files = filesRead === 1 ? "1 file" : `${filesRead} files`
  const notFound =
    filesRead === 0
      ? "NOT SEARCHED, because there are no TypeScript or JavaScript files here"
      : `NO LINE FOUND FOR THESE IN ${files} (the search can miss a call split over several lines)`
  return [
    title,
    "",
    ...section(
      "TSC REPORTS THESE",
      changes.filter(({ compilerReports }) => compilerReports),
    ),
    ...section(
      `THESE COMPILE, SO READ THE LINES (a text search of ${files}: some lines will be fine)`,
      silent.filter(({ places }) => places.length > 0),
    ),
    ...(clear.isEmpty ? [] : [notFound, "", ...clear.map(({ since, title }) => `${since}  ${title}`), ""]),
    `The reasons are in the CHANGELOG: https://github.com/jordanburke/functype/blob/main/packages/functype/CHANGELOG.md`,
    ...(isAfter("2.0.0", from)
      ? [`For code from 1.x, step 2 of the guide also lists silent changes this does not search for: ${GUIDE_URL}`]
      : []),
  ].join("\n")
}
