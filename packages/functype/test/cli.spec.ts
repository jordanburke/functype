import { describe, expect, it } from "vitest"

import { CATEGORIES, INTERFACES, TYPES, VERSION } from "@/cli/data"
import {
  formatInterfaces,
  formatJson,
  formatOverview,
  formatType,
  getAllTypeNames,
  getInterfacesData,
  getOverviewData,
  getType,
} from "@/cli/formatters"
import { FULL_INTERFACES } from "@/cli/full-interfaces"

describe("CLI Data", () => {
  it("should have all expected types", () => {
    const expectedTypes = [
      "Option",
      "Either",
      "Try",
      "List",
      "Set",
      "Map",
      "Lazy",
      "LazyList",
      "Cond",
      "Match",
      "Brand",
      "ValidatedBrand",
      "Tuple",
      "Stack",
    ]
    for (const type of expectedTypes) {
      expect(TYPES[type]).toBeDefined()
    }
  })

  it("should have all expected interfaces", () => {
    const expectedInterfaces = [
      "Functor",
      "Applicative",
      "Monad",
      "Foldable",
      "Extractable",
      "Matchable",
      "Traversable",
      "Collection",
      "Serializable",
    ]
    for (const iface of expectedInterfaces) {
      expect(INTERFACES[iface]).toBeDefined()
    }
  })

  it("should have categories covering all types", () => {
    const allCategoryTypes = Object.values(CATEGORIES).flat()
    const allTypes = Object.keys(TYPES)

    for (const type of allTypes) {
      expect(allCategoryTypes).toContain(type)
    }
  })

  it("should have version defined", () => {
    expect(VERSION).toBeDefined()
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })
})

describe("CLI Formatters", () => {
  describe("formatOverview", () => {
    it("should include version", () => {
      const output = formatOverview()
      expect(output).toContain(VERSION)
    })

    it("should include all categories", () => {
      const output = formatOverview()
      expect(output).toContain("CORE")
      expect(output).toContain("COLLECTION")
      expect(output).toContain("EFFECT")
      expect(output).toContain("UTILITY")
    })

    it("should include all core types", () => {
      const output = formatOverview()
      expect(output).toContain("Option")
      expect(output).toContain("Either")
      expect(output).toContain("Try")
    })

    it("should include usage hints", () => {
      const output = formatOverview()
      expect(output).toContain("npx functype <Type>")
      expect(output).toContain("npx functype interfaces")
    })
  })

  describe("formatType", () => {
    it("should format Option correctly", () => {
      const result = getType("Option")
      expect(result).toBeDefined()
      const output = formatType(result!.name, result!.data)

      expect(output).toContain("Option<T>")
      expect(output).toContain("Functor")
      expect(output).toContain("Monad")
      expect(output).toContain("CREATE")
      expect(output).toContain("TRANSFORM")
      expect(output).toContain("EXTRACT")
      expect(output).toContain("CHECK")
      expect(output).toContain(".map(f)")
      expect(output).toContain(".flatMap(f)")
    })

    it("should format Either correctly", () => {
      const result = getType("Either")
      expect(result).toBeDefined()
      const output = formatType(result!.name, result!.data)

      expect(output).toContain("Either<T>")
      expect(output).toContain("Right(v)")
      expect(output).toContain("Left(e)")
      expect(output).toContain(".isRight")
      expect(output).toContain(".isLeft")
    })
  })

  describe("formatInterfaces", () => {
    it("should include all interfaces", () => {
      const output = formatInterfaces()
      expect(output).toContain("Functor<A>")
      expect(output).toContain("Monad<A>")
      expect(output).toContain("Foldable<A>")
      expect(output).toContain("Extractable<A>")
    })

    it("should include method signatures", () => {
      const output = formatInterfaces()
      expect(output).toContain(".map<B>(f: A => B)")
      expect(output).toContain(".flatMap<B>(f: A => Monad<B>)")
      expect(output).toContain(".fold<B, C = B>")
    })

    it("should show inheritance", () => {
      const output = formatInterfaces()
      expect(output).toContain("extends Functor")
      expect(output).toContain("extends Applicative")
    })
  })

  describe("getType", () => {
    it("should find types case-insensitively", () => {
      expect(getType("Option")).toBeDefined()
      expect(getType("option")).toBeDefined()
      expect(getType("OPTION")).toBeDefined()
      expect(getType("Option")?.name).toBe("Option")
      expect(getType("option")?.name).toBe("Option")
    })

    it("should return undefined for unknown types", () => {
      expect(getType("UnknownType")).toBeUndefined()
      expect(getType("")).toBeUndefined()
    })
  })

  describe("getAllTypeNames", () => {
    it("should return all type names", () => {
      const names = getAllTypeNames()
      expect(names.length).toBeGreaterThanOrEqual(16)
      expect(names).toContain("Option")
      expect(names).toContain("Either")
      expect(names).toContain("List")
    })
  })

  describe("JSON output", () => {
    it("should produce valid JSON for overview", () => {
      const data = getOverviewData()
      const json = formatJson(data)
      const parsed = JSON.parse(json)

      expect(parsed.version).toBe(VERSION)
      expect(parsed.types).toBeDefined()
      expect(parsed.categories).toBeDefined()
    })

    it("should produce valid JSON for interfaces", () => {
      const data = getInterfacesData()
      const json = formatJson(data)
      const parsed = JSON.parse(json)

      expect(parsed.Functor).toBeDefined()
      expect(parsed.Monad).toBeDefined()
    })

    it("should produce valid JSON for type", () => {
      const result = getType("Option")
      const json = formatJson({ [result!.name]: result!.data })
      const parsed = JSON.parse(json)

      expect(parsed.Option).toBeDefined()
      expect(parsed.Option.interfaces).toContain("Functor")
    })
  })
})

describe("Token Efficiency", () => {
  it("overview should be reasonably compact", () => {
    const output = formatOverview()
    // Rough word count as token estimate.
    // Target: ~900 tokens, so ~800 words. Bumped from 400 in 1.2.0 (Decoder +
    // DecoderError + Serialization + SerializedError), from 600 in 1.3.0
    // (Service category + Logger), from 650 post-1.3.1 (TaskOutcome +
    // TaskResult added for MCP registry reconciliation), from 700 when
    // Exit was registered alongside the Die variant, and from 750 when
    // Wire<T> landed as the serialization-boundary marker (#285), and from
    // 800 in 1.10.0 when the module-registry spec forced the five public
    // types that had shipped unregistered — Do, Identity, Ref, TracedOption,
    // Tracer — into the data (the Logger entry was trimmed to offset part of
    // it). Lowered to 800 in 2.0, when deleting Task, TaskOutcome and
    // TaskResult took the overview to 742 words. Still very compact for an
    // LLM-targeted overview across 33 types.
    //
    // This is a ratchet, not a cap to design around: keep descriptions terse
    // (the full prose belongs in the interface JSDoc, which `--full` prints)
    // and bump this with a reason when a genuinely new type lands.
    const wordCount = output.split(/\s+/).length
    expect(wordCount).toBeLessThan(800)
  })

  it("type output should be compact", () => {
    const result = getType("Option")
    const output = formatType(result!.name, result!.data)
    const wordCount = output.split(/\s+/).length
    // Target: <200 tokens per type
    expect(wordCount).toBeLessThan(200)
  })

  it("interfaces output should be compact", () => {
    const output = formatInterfaces()
    const wordCount = output.split(/\s+/).length
    // Target: <300 tokens
    expect(wordCount).toBeLessThan(350)
  })
})

describe("Full Interfaces", () => {
  it("should have full interface definitions", () => {
    expect(Object.keys(FULL_INTERFACES).length).toBeGreaterThanOrEqual(8)
  })

  it("should include Exit as a union of its four variants", () => {
    expect(FULL_INTERFACES.Exit).toContain("export type Exit<E extends Type, A extends Type> =")
    expect(FULL_INTERFACES.Exit).toContain("export interface ExitBase<E extends Type, A extends Type>")
    ;["SuccessExitOf", "FailureExitOf", "DieExitOf", "InterruptedExitOf"].forEach((variant) => {
      expect(FULL_INTERFACES.Exit).toContain(`export interface ${variant}<E extends Type, A extends Type>`)
    })
    expect(FULL_INTERFACES.Exit).toContain("isDie(): this is DieExitOf<E, A>")
    // The scan stops at the end of each definition, so no implementation leaks into the docs.
    expect(FULL_INTERFACES.Exit).not.toContain("define<")
  })

  it("should include Option interface with JSDoc", () => {
    expect(FULL_INTERFACES.Option).toBeDefined()
    expect(FULL_INTERFACES.Option).toContain("export type Option<T extends Type> = SomeOf<T> | NoneOf<T>")
    expect(FULL_INTERFACES.Option).toContain("export interface OptionBase<out T")
    expect(FULL_INTERFACES.Option).toContain("export interface SomeOf<out T")
    expect(FULL_INTERFACES.Option).toContain("export interface NoneOf<out T")
    // The scan stops at the end of each definition, so no implementation leaks into the docs.
    expect(FULL_INTERFACES.Option).not.toContain("define<")
    expect(FULL_INTERFACES.Either).not.toContain("RightConstructor")
    expect(FULL_INTERFACES.Option).toContain("Returns true if this Option is a Some")
    expect(FULL_INTERFACES.Option).toContain("isSome()")
    expect(FULL_INTERFACES.Option).toContain("map<U")
    expect(FULL_INTERFACES.Option).toContain("flatMap<U")
  })

  it("should include Either type", () => {
    expect(FULL_INTERFACES.Either).toBeDefined()
    expect(FULL_INTERFACES.Either).toContain("export type Either<L")
    expect(FULL_INTERFACES.Either).toContain("LeftOf")
    expect(FULL_INTERFACES.Either).toContain("RightOf")
    expect(FULL_INTERFACES.Either).toContain("isLeft()")
    expect(FULL_INTERFACES.Either).toContain("isRight()")
    expect(FULL_INTERFACES.Either).toContain("foldAsync")
  })

  it("should include List interface", () => {
    expect(FULL_INTERFACES.List).toBeDefined()
    expect(FULL_INTERFACES.List).toContain("export interface List<out A")
  })

  it("should include type definitions (not just interfaces)", () => {
    // Stack is defined as a type
    expect(FULL_INTERFACES.Stack).toBeDefined()
    expect(FULL_INTERFACES.Stack).toContain("export type Stack<A")
  })

  it("should produce valid JSON for full interfaces", () => {
    const json = formatJson(FULL_INTERFACES)
    const parsed = JSON.parse(json)

    expect(parsed.Option).toBeDefined()
    expect(typeof parsed.Option).toBe("string")
    expect(parsed.Option).toContain("export interface")
  })
})
