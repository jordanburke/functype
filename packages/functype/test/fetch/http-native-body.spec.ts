import { describe, expect, it } from "vitest"

import type { Encoder } from "@/decoder"
import { Http } from "@/fetch/Http"

type Sent = { readonly contentType: string | null; readonly text: string; readonly body: unknown }

/**
 * A fetch that builds the real platform `Request` from what Http passes it, so each test sees the
 * Content-Type and bytes the runtime would put on the wire, and fails if the runtime refuses the init.
 */
const recordingFetch = () => {
  const sent: Sent[] = []
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init)
    sent.push({ contentType: request.headers.get("content-type"), text: await request.text(), body: init?.body })
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } })
  }
  return { fetch, sent }
}

const post = async (body: unknown, headers?: Record<string, string>): Promise<Sent> => {
  const { fetch, sent } = recordingFetch()
  await Http.client({ fetch })
    .post("https://api.test/token", { body, ...(headers ? { headers } : {}) })
    .runOrThrow()
  const first = sent[0]
  if (!first) throw new Error("fetch was not called")
  return first
}

/** Issue 686: Http sent every object body as JSON, so fetch's own body types went out as `{}`. */
describe("Http native fetch bodies", () => {
  it("sends URLSearchParams as a form, untouched", async () => {
    const params = new URLSearchParams({ grant_type: "refresh_token", a: "b" })
    const sent = await post(params)
    expect(sent.body).toBe(params)
    expect(sent.contentType).toBe("application/x-www-form-urlencoded;charset=UTF-8")
    expect(sent.text).toBe("grant_type=refresh_token&a=b")
  })

  it("sends FormData as multipart, with its boundary", async () => {
    const form = new FormData()
    form.append("name", "alice")
    const sent = await post(form)
    expect(sent.body).toBe(form)
    expect(sent.contentType).toMatch(/^multipart\/form-data; boundary=/)
    expect(sent.text).toContain('name="name"')
    expect(sent.text).toContain("alice")
  })

  it("sends a Blob as is, with the Blob's own type", async () => {
    const blob = new Blob(["x,y"], { type: "text/csv" })
    const sent = await post(blob)
    expect(sent.body).toBe(blob)
    expect(sent.contentType).toBe("text/csv")
    expect(sent.text).toBe("x,y")
  })

  it("sends a typed array as bytes, with no JSON Content-Type", async () => {
    const bytes = new Uint8Array([104, 105])
    const sent = await post(bytes)
    expect(sent.body).toBe(bytes)
    expect(sent.contentType).toBeNull()
    expect(sent.text).toBe("hi")
  })

  it("sends an ArrayBuffer as bytes", async () => {
    const buffer = new Uint8Array([104, 105]).buffer
    const sent = await post(buffer)
    expect(sent.body).toBe(buffer)
    expect(sent.contentType).toBeNull()
    expect(sent.text).toBe("hi")
  })

  it("sends a DataView as bytes", async () => {
    const view = new DataView(new Uint8Array([104, 105]).buffer)
    const sent = await post(view)
    expect(sent.body).toBe(view)
    expect(sent.text).toBe("hi")
  })

  it("sends a Node Buffer as bytes, not as its JSON form", async () => {
    // eslint-disable-next-line no-restricted-globals -- the test covers Node's Buffer
    const buffer = Buffer.from("hi")
    const sent = await post(buffer)
    expect(sent.body).toBe(buffer)
    expect(sent.text).toBe("hi")
  })

  it("sends a ReadableStream, marked half-duplex so Node's fetch accepts it", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("hi"))
        controller.close()
      },
    })
    const { fetch, sent } = recordingFetch()
    const inits: (RequestInit | undefined)[] = []
    await Http.client({
      fetch: (input, init) => {
        inits.push(init)
        return fetch(input, init)
      },
    })
      .post("https://api.test/upload", { body: stream })
      .runOrThrow()
    expect(sent[0]?.text).toBe("hi")
    expect(inits[0]).toMatchObject({ duplex: "half" })
  })

  it("leaves duplex off for a body that isn't a stream", async () => {
    const inits: (RequestInit | undefined)[] = []
    const { fetch } = recordingFetch()
    await Http.client({
      fetch: (input, init) => {
        inits.push(init)
        return fetch(input, init)
      },
    })
      .post("https://api.test/token", { body: { a: 1 } })
      .runOrThrow()
    expect(inits[0]).not.toHaveProperty("duplex")
  })

  it("still sends a plain object as JSON", async () => {
    const sent = await post({ a: 1 })
    expect(sent.contentType).toBe("application/json")
    expect(sent.text).toBe('{"a":1}')
  })

  it("lets an explicit Content-Type win over a native body's own", async () => {
    const sent = await post(new URLSearchParams({ a: "b" }), { "Content-Type": "text/plain" })
    expect(sent.contentType).toBe("text/plain")
    expect(sent.text).toBe("a=b")
  })
})

/** The caller's Content-Type used to lose to `application/json`, or be joined with it. */
describe("Http explicit Content-Type", () => {
  it("keeps the caller's Content-Type for a JSON body", async () => {
    const sent = await post({ a: 1 }, { "Content-Type": "application/vnd.api+json" })
    expect(sent.contentType).toBe("application/vnd.api+json")
    expect(sent.text).toBe('{"a":1}')
  })

  it("keeps it when the caller spells the header in lowercase", async () => {
    const sent = await post({ a: 1 }, { "content-type": "application/vnd.api+json" })
    expect(sent.contentType).toBe("application/vnd.api+json")
  })

  it("keeps it when encode owns the body", async () => {
    const { fetch, sent } = recordingFetch()
    const encode: Encoder<{ readonly n: number }> = (v) => ({ count: v.n })
    await Http.client({ fetch })
      .post("https://api.test/token", { body: { n: 2 }, encode, headers: { "CONTENT-TYPE": "application/ld+json" } })
      .runOrThrow()
    expect(sent[0]?.contentType).toBe("application/ld+json")
    expect(sent[0]?.text).toBe('{"count":2}')
  })

  it("keeps it when it comes from the client's default headers", async () => {
    const { fetch, sent } = recordingFetch()
    await Http.client({ fetch, defaultHeaders: { "content-type": "application/problem+json" } })
      .post("https://api.test/token", { body: { a: 1 } })
      .runOrThrow()
    expect(sent[0]?.contentType).toBe("application/problem+json")
  })
})
