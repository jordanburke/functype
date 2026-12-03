import { describe, expect, it } from "vitest"

import type { Encoder } from "@/decoder"
import { Http } from "@/fetch/Http"
import { IO } from "@/io"
import { runInNewContext } from "node:vm"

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

const post = async (
  body: unknown,
  headers?: Record<string, string>,
  defaultHeaders?: Record<string, string>,
): Promise<Sent> => {
  const { fetch, sent } = recordingFetch()
  await Http.client({ fetch, ...(defaultHeaders ? { defaultHeaders } : {}) })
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
    expect(sent.contentType).toBeNull()
    expect(sent.text).toBe("hi")
  })

  it("sends a Node Buffer as bytes, not as its JSON form", async () => {
    // eslint-disable-next-line no-restricted-globals -- the test covers Node's Buffer
    const buffer = Buffer.from("hi")
    const sent = await post(buffer)
    expect(sent.body).toBe(buffer)
    expect(sent.contentType).toBeNull()
    expect(sent.text).toBe("hi")
  })

  it("sends an ArrayBuffer from another realm as bytes", async () => {
    const buffer = runInNewContext("new Uint8Array([104, 105]).buffer") as ArrayBuffer
    expect(buffer instanceof ArrayBuffer).toBe(false)
    const sent = await post(buffer)
    expect(sent.body).toBe(buffer)
    expect(sent.text).toBe("hi")
  })

  it("sends a Blob with no type with no Content-Type", async () => {
    const sent = await post(new Blob(["x"]))
    expect(sent.contentType).toBeNull()
    expect(sent.text).toBe("x")
  })

  it("sends a native body a beforeRequest hook swaps in", async () => {
    const { fetch, sent } = recordingFetch()
    await Http.client({
      fetch,
      beforeRequest: (req) => IO.succeed({ ...req, body: new URLSearchParams({ a: "b" }) }),
    })
      .post("https://api.test/token", { body: { a: "b" } })
      .runOrThrow()
    expect(sent[0]?.contentType).toBe("application/x-www-form-urlencoded;charset=UTF-8")
    expect(sent[0]?.text).toBe("a=b")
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

/** A Content-Type from the client's defaultHeaders and one from the call used to go out side by side. */
describe("Http default and per-call headers", () => {
  it("lets the call's Content-Type replace the default's, in any spelling", async () => {
    const sent = await post(
      { a: 1 },
      { "content-type": "application/vnd.api+json" },
      { "Content-Type": "application/json" },
    )
    expect(sent.contentType).toBe("application/vnd.api+json")
  })

  it("matches other headers in any spelling too", async () => {
    const { fetch } = recordingFetch()
    const inits: (RequestInit | undefined)[] = []
    await Http.client({
      fetch: (input, init) => {
        inits.push(init)
        return fetch(input, init)
      },
      defaultHeaders: { Authorization: "Bearer old" },
    })
      .post("https://api.test/token", { body: { a: 1 }, headers: { authorization: "Bearer new" } })
      .runOrThrow()
    expect(new Headers(inits[0]?.headers).get("authorization")).toBe("Bearer new")
  })

  it("keeps the other default headers", async () => {
    const { fetch } = recordingFetch()
    const inits: (RequestInit | undefined)[] = []
    await Http.client({
      fetch: (input, init) => {
        inits.push(init)
        return fetch(input, init)
      },
      defaultHeaders: { "X-Request-Source": "test", "Content-Type": "application/json" },
    })
      .post("https://api.test/token", { body: new URLSearchParams({ a: "b" }) })
      .runOrThrow()
    expect(new Headers(inits[0]?.headers).get("x-request-source")).toBe("test")
  })

  it("drops a default JSON Content-Type for a URLSearchParams body", async () => {
    const sent = await post(new URLSearchParams({ a: "b" }), undefined, { "Content-Type": "application/json" })
    expect(sent.contentType).toBe("application/x-www-form-urlencoded;charset=UTF-8")
    expect(sent.text).toBe("a=b")
  })

  it("drops a default Content-Type for a FormData body, so multipart keeps its boundary", async () => {
    const form = new FormData()
    form.append("name", "alice")
    const sent = await post(form, undefined, { "content-type": "application/json" })
    expect(sent.contentType).toMatch(/^multipart\/form-data; boundary=/)
  })

  it("keeps a default Content-Type for a byte body, which has no type of its own", async () => {
    const sent = await post(new Uint8Array([104, 105]), undefined, { "Content-Type": "application/octet-stream" })
    expect(sent.contentType).toBe("application/octet-stream")
  })

  it("keeps a Content-Type set on the call for a form body", async () => {
    const sent = await post(
      new URLSearchParams({ a: "b" }),
      { "Content-Type": "text/plain" },
      { "Content-Type": "application/json" },
    )
    expect(sent.contentType).toBe("text/plain")
  })

  it("drops a default Content-Type for a Blob that has its own type", async () => {
    const sent = await post(new Blob(["x"], { type: "image/png" }), undefined, { "Content-Type": "application/json" })
    expect(sent.contentType).toBe("image/png")
  })

  it("keeps a default Content-Type for a Blob with no type", async () => {
    const sent = await post(new Blob(["x"]), undefined, { "Content-Type": "application/octet-stream" })
    expect(sent.contentType).toBe("application/octet-stream")
  })

  it("keeps a default Content-Type when encode sends a form body as JSON", async () => {
    const { fetch, sent } = recordingFetch()
    const encode: Encoder<URLSearchParams> = (p) => ({ a: p.get("a") })
    await Http.client({ fetch, defaultHeaders: { "Content-Type": "application/vnd.api+json" } })
      .post("https://api.test/token", { body: new URLSearchParams({ a: "b" }), encode })
      .runOrThrow()
    expect(sent[0]?.contentType).toBe("application/vnd.api+json")
    expect(sent[0]?.text).toBe('{"a":"b"}')
  })
})

/** The default Content-Type is dropped based on the body the hook returns, not the one the call passed. */
describe("Http default Content-Type and beforeRequest", () => {
  const withHook = (
    defaultHeaders: Record<string, string>,
    swap: (body: unknown, headers: Record<string, string>) => { body: unknown; headers: Record<string, string> },
  ) => {
    const { fetch, sent } = recordingFetch()
    const client = Http.client({
      fetch,
      defaultHeaders,
      beforeRequest: (req) => IO.succeed({ ...req, ...swap(req.body, req.headers ?? {}) }),
    })
    return { client, sent }
  }

  it("drops it when the hook swaps in a URLSearchParams body", async () => {
    const { client, sent } = withHook({ "Content-Type": "application/json" }, (_, headers) => ({
      body: new URLSearchParams({ a: "b" }),
      headers,
    }))
    await client.post("https://api.test/token", { body: { a: 1 } }).runOrThrow()
    expect(sent[0]?.contentType).toBe("application/x-www-form-urlencoded;charset=UTF-8")
    expect(sent[0]?.text).toBe("a=b")
  })

  it("drops it when the hook swaps in a FormData body", async () => {
    const form = new FormData()
    form.append("name", "alice")
    const { client, sent } = withHook({ "content-type": "application/json" }, (_, headers) => ({ body: form, headers }))
    await client.post("https://api.test/upload", { body: { a: 1 } }).runOrThrow()
    expect(sent[0]?.contentType).toMatch(/^multipart\/form-data; boundary=/)
  })

  it("keeps it when the hook swaps a form body for an object", async () => {
    const { client, sent } = withHook({ "Content-Type": "application/vnd.api+json" }, (_, headers) => ({
      body: { a: 1 },
      headers,
    }))
    await client.post("https://api.test/token", { body: new URLSearchParams({ a: "b" }) }).runOrThrow()
    expect(sent[0]?.contentType).toBe("application/vnd.api+json")
    expect(sent[0]?.text).toBe('{"a":1}')
  })

  it("keeps a Content-Type the hook sets, even for a form body", async () => {
    const { client, sent } = withHook({ "Content-Type": "application/json" }, (body, headers) => ({
      body,
      headers: { ...headers, "Content-Type": "text/plain" },
    }))
    await client.post("https://api.test/token", { body: new URLSearchParams({ a: "b" }) }).runOrThrow()
    expect(sent[0]?.contentType).toBe("text/plain")
  })
})

/** Header names that differ only in spelling used to survive side by side, and a renaming hook hid the inherited type. */
describe("Http header names in any spelling", () => {
  it("drops the inherited Content-Type for a form when a hook lowercases the header names", async () => {
    const { fetch, sent } = recordingFetch()
    await Http.client({
      fetch,
      defaultHeaders: { "Content-Type": "application/json" },
      beforeRequest: (req) =>
        IO.succeed({ ...req, headers: Object.fromEntries(new Headers(req.headers ?? {}).entries()) }),
    })
      .post("https://api.test/token", { body: new URLSearchParams({ a: "b" }) })
      .runOrThrow()
    expect(sent[0]?.contentType).toBe("application/x-www-form-urlencoded;charset=UTF-8")
  })

  it("keeps the last of two Content-Type spellings in defaultHeaders, for a JSON body", async () => {
    const sent = await post({ a: 1 }, undefined, {
      "Content-Type": "application/json",
      "content-type": "application/vnd.api+json",
    })
    expect(sent.contentType).toBe("application/vnd.api+json")
  })

  it("drops both Content-Type spellings in defaultHeaders for a FormData body", async () => {
    const form = new FormData()
    form.append("name", "alice")
    const sent = await post(form, undefined, {
      "Content-Type": "application/json",
      "content-type": "application/vnd.api+json",
    })
    expect(sent.contentType).toMatch(/^multipart\/form-data; boundary=/)
  })

  it("keeps the last of two Content-Type spellings on one call", async () => {
    const sent = await post({ a: 1 }, { "Content-Type": "text/plain", "content-type": "application/vnd.api+json" })
    expect(sent.contentType).toBe("application/vnd.api+json")
  })

  it("keeps a Content-Type a renaming hook changes, for a form body", async () => {
    const { fetch, sent } = recordingFetch()
    await Http.client({
      fetch,
      defaultHeaders: { "Content-Type": "application/json" },
      beforeRequest: (req) => IO.succeed({ ...req, headers: { "content-type": "text/plain" } }),
    })
      .post("https://api.test/token", { body: new URLSearchParams({ a: "b" }) })
      .runOrThrow()
    expect(sent[0]?.contentType).toBe("text/plain")
  })
})

/** A hook's headers are reduced to one value per name too, so a second spelling never goes out joined. */
describe("Http header names a beforeRequest hook adds", () => {
  const hookClient = (
    defaultHeaders: Record<string, string>,
    hook: (headers: Record<string, string>, body: unknown) => { headers: Record<string, string>; body: unknown },
  ) => {
    const { fetch, sent } = recordingFetch()
    const inits: (RequestInit | undefined)[] = []
    const client = Http.client({
      fetch: (input, init) => {
        inits.push(init)
        return fetch(input, init)
      },
      defaultHeaders,
      beforeRequest: (req) => IO.succeed({ ...req, ...hook(req.headers ?? {}, req.body) }),
    })
    return { client, sent, inits }
  }

  it("sends the hook's lowercase content-type alone for a form body", async () => {
    const { client, sent } = hookClient({ "Content-Type": "application/json" }, (headers, body) => ({
      headers: { ...headers, "content-type": "text/plain" },
      body,
    }))
    await client.post("https://api.test/token", { body: new URLSearchParams({ a: "b" }) }).runOrThrow()
    expect(sent[0]?.contentType).toBe("text/plain")
  })

  it("sends the hook's lowercase content-type alone for a JSON body", async () => {
    const { client, sent } = hookClient({ "Content-Type": "application/json" }, (headers, body) => ({
      headers: { ...headers, "content-type": "text/plain" },
      body,
    }))
    await client.post("https://api.test/token", { body: { a: 1 } }).runOrThrow()
    expect(sent[0]?.contentType).toBe("text/plain")
  })

  it("sends the form type a hook adds when it swaps in a form body", async () => {
    const { client, sent } = hookClient({ "Content-Type": "application/json" }, (headers) => ({
      headers: { ...headers, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ a: "b" }),
    }))
    await client.post("https://api.test/token", { body: { a: 1 } }).runOrThrow()
    expect(sent[0]?.contentType).toBe("application/x-www-form-urlencoded")
    expect(sent[0]?.text).toBe("a=b")
  })

  it("keeps the last of two spellings a hook returns", async () => {
    const { client, sent } = hookClient({}, (_, body) => ({
      headers: { "Content-Type": "a/a", "content-type": "b/b" },
      body,
    }))
    await client.post("https://api.test/token", { body: { a: 1 } }).runOrThrow()
    expect(sent[0]?.contentType).toBe("b/b")
  })

  it("drops a padded default when a hook round-trips the headers through Headers", async () => {
    const { client, sent } = hookClient({ "Content-Type": "application/json " }, (headers, body) => ({
      headers: Object.fromEntries(new Headers(headers).entries()),
      body,
    }))
    await client.post("https://api.test/token", { body: new URLSearchParams({ a: "b" }) }).runOrThrow()
    expect(sent[0]?.contentType).toBe("application/x-www-form-urlencoded;charset=UTF-8")
  })

  it("keeps the last of two spellings of a header other than Content-Type", async () => {
    const { client, inits } = hookClient({ Accept: "a/a", accept: "b/b" }, (headers, body) => ({ headers, body }))
    await client.post("https://api.test/token", { body: { a: 1 } }).runOrThrow()
    expect(new Headers(inits[0]?.headers).get("accept")).toBe("b/b")
  })
})
