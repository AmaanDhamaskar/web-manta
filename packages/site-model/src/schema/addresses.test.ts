// The allow-list for link addresses, and the bare web and email address values
// built on it: what is safe to put in a link, that a Link and the allow-list
// agree, and that blocks can use the shared values and nothing hand-written.

import { describe, expect, it } from "vitest";
import * as z from "zod";

import { testRegistry } from "../fixtures";
import { validateSection } from "../registry";
import { emailAddressSchema, isSafeLinkAddress, webAddressSchema } from "./addresses";
import { describeFieldAt, describeFields, findFieldProblems } from "./fields";
import { field, readFieldMeta, toLabelledJsonSchema } from "./labels";
import { parseWith } from "./problems";
import { linkSchema } from "./values";

const accepted = [
  "https://example.com",
  "http://example.com/menu?day=1#cakes",
  "HTTPS://EXAMPLE.COM/Path",
  "HtTpS://example.com",
  "https://shop.example.co.uk/a",
  "https://bücher.de/Menü",
  "https://xn--bcher-kva.de/",
  "https://example.com:8080/book",
  "https://example.com/caf%C3%A9?q=a%20b",
  "https://example.com/@bakery",
  "https://example.com?x",
  "https://example.com#top",
  "mailto:hello@example.com",
  "MAILTO:first.last+cakes@example.co.uk",
  "Mailto:hello@example.com",
  "tel:0113 496 0000",
  "tel:+44 (0)113 496-0000",
  "TEL:01134960000",
  "https://1.2.3.4",
  "https://255.255.255.255:8443/menu",
  "https://[::1]",
  "https://[2001:db8::1]:443/book",
  "https://EXAMPLE.co.uk:8080",
  "https://straße.de/Grüße",
  // Digits in a host name, at the start of a label and inside one.
  "https://bakery24.com",
  "https://web1.example.com",
  "https://24bakery.com",
  // Combining marks in a host name: Devanagari vowel signs and a virama.
  "https://हिन्दी.com",
  "https://e\u0301xample.com",
  // The largest port, and the longest label.
  "https://example.com:65535",
  `https://${"a".repeat(63)}.com`,
];

const refused: [string, unknown][] = [
  ["script", "javascript:alert(1)"],
  ["script in mixed case", "JaVaScRiPt:alert(1)"],
  ["script after a space", " javascript:alert(1)"],
  ["script after a tab", "\tjavascript:alert(1)"],
  ["script after a line break", "\njavascript:alert(1)"],
  ["script after a control character", "\u0001javascript:alert(1)"],
  ["script after a NUL", "\u0000javascript:alert(1)"],
  ["script after a no-break space", " javascript:alert(1)"],
  ["script after a zero-width space", "​javascript:alert(1)"],
  ["script with a tab inside the scheme", "java\tscript:alert(1)"],
  ["script with a line break inside the scheme", "java\nscript:alert(1)"],
  ["script with a percent-encoded scheme", "javascript%3Aalert(1)"],
  ["script with a percent-encoded letter", "%6Aavascript:alert(1)"],
  ["a data address", "data:text/html,<script>alert(1)</script>"],
  ["a data address in mixed case", "DaTa:text/html;base64,PHNjcmlwdD4="],
  ["a data address after a space", " data:text/html,hi"],
  ["a data address after a control character", "\u001fdata:text/html,hi"],
  ["a vbscript address", "VBScript:msgbox(1)"],
  ["a file address", "file:///etc/passwd"],
  ["an ftp address", "ftp://example.com"],
  ["no scheme", "example.com"],
  ["a path on this site", "/menu"],
  ["a place on this page", "#top"],
  ["a protocol-relative address", "//example.com"],
  ["a protocol-relative address with backslashes", "\\\\example.com"],
  ["backslashes after the scheme", "https:\\\\example.com"],
  ["a backslash after the host", "https://example.com\\@evil.example"],
  ["a backslash in the path", "https://example.com/menu\\cakes"],
  ["a user name before the host", "https://user@example.com"],
  ["a user name and password before the host", "https://bank.example:pin@evil.example"],
  ["a scheme without slashes", "https:example.com"],
  ["a scheme with one slash", "https:/example.com"],
  ["a percent-encoded scheme separator", "https%3A//example.com"],
  ["a leading space", " https://example.com"],
  ["a trailing space", "https://example.com "],
  ["a space inside", "https://example.com/a b"],
  ["a tab inside", "https://exa\tmple.com"],
  ["a line break at the end", "https://example.com/\n"],
  ["a NUL inside", "https://example.com/\u0000"],
  ["a zero-width space in the host", "https://exa​mple.com"],
  ["a direction mark", "https://example.com/‮gpj.exe"],
  ["a host that is not a domain name", "https://localhost"],
  ["an address that is only the scheme", "https://"],
  ["an email address with nothing after mailto", "mailto:"],
  ["an email address after a space", "mailto: hello@example.com"],
  ["an email address with a subject", "mailto:hello@example.com?subject=Cake"],
  ["two email addresses", "mailto:a@example.com,b@example.com"],
  ["an email address that is not one", "mailto:hello"],
  ["a phone number with nothing after tel", "tel:"],
  ["a phone number too short", "tel:12"],
  ["a phone number with a trailing space", "tel:0113 496 0000 "],
  ["a phone number with letters", "tel:0113-CAKE"],
  ["an empty address", ""],
  ["something that is not text", 5],
  ["nothing", null],
  ["an object", { href: "https://example.com" }],
  ["an object that reads as an address", { toString: () => "mailto:hello@example.com" }],
  [
    "a revoked proxy",
    (() => {
      const { proxy, revoke } = Proxy.revocable({}, {});
      revoke();
      return proxy;
    })(),
  ],
  ["an email address after two slashes", "mailto://hello@example.com"],
  ["a host with a fraction slash", "https://google.com\u2044login.evil.example"],
  ["a host with a division slash", "https://google.com\u2215login.evil.example"],
  ["a host with a big solidus", "https://google.com\u29f8login.evil.example"],
  ["a percent-encoded host", "https://%65%76%69%6c.com"],
  ["a percent-encoded letter in the host", "https://exa%6Dple.com"],
  ["a combining grapheme joiner in the host", "https://ex\u034fample.com"],
  ["a variation selector in the host", "https://example\ufe0f.com"],
  ["a Hangul filler in the path", "https://example.com/\u3164"],
  ["a soft hyphen in the path", "https://example.com/a\u00adb"],
  ["a symbol in the host", "https://\u2603.example"],
  ["a superscript digit in the host", "https://example\u00b2.com"],
  ["an underscore in the host", "https://my_site.example.com"],
  ["an empty host", "https:///example.com"],
  ["an empty host and two slashes", "https:////example.com"],
  ["a host ending with a dot", "https://example.com."],
  ["a one-word host", "https://localhost"],
  ["a number for a host", "https://2130706433"],
  ["a number with a leading zero", "https://01.2.3.4"],
  ["a number out of range", "https://256.1.1.1"],
  ["a port too long", "https://example.com:123456"],
  ["a port with letters", "https://example.com:80a"],
  ["an IPv6 address without its closing bracket", "https://[::1"],
  ["an IPv6 address that is not one", "https://[zz::1]"],
  ["an empty port", "https://example.com:"],
  // Refused by the second check, Zod's web-address check, on the host as the
  // browser reads it: the pattern alone accepts each of these.
  ["a one-letter top-level name", "https://example.c"],
  ["a top-level name with a digit", "https://example.co1"],
  ["a label starting with a hyphen", "https://-example.com"],
  ["a label ending with a hyphen", "https://example-.com"],
  ["a label over 63 characters", `https://${"a".repeat(64)}.com`],
  ["a host over 253 characters", `https://${"a.".repeat(126)}com`],
  ["a port over 65535", "https://example.com:99999"],
  ["a port just over 65535", "https://example.com:65536"],
  ["an IPv6 address with two double colons", "https://[1::2::3]"],
  ["a label starting with a combining mark", "https://\u0301example.com"],
  ["a top-level name in Cyrillic", "https://пример.рф"],
  ["a top-level name in Japanese", "https://例え.テスト"],
  ["a top-level name in its xn-- form", "https://example.xn--p1ai"],
];

describe("isSafeLinkAddress", () => {
  it.each(accepted)("accepts %j", (address) => {
    expect(isSafeLinkAddress(address)).toBe(true);
  });

  it.each(refused)("refuses %s", (_name, address) => {
    expect(isSafeLinkAddress(address)).toBe(false);
  });

  it("accepts a web address exactly when a link to another website does", () => {
    const link = (href: string) => ({ label: "Go", to: { kind: "url", href } });
    for (const [, address] of [...accepted.map((value) => ["", value] as const), ...refused]) {
      if (typeof address !== "string" || !/^https?:/iu.test(address)) continue;
      expect(linkSchema.safeParse(link(address)).success, address).toBe(isSafeLinkAddress(address));
    }
  });

  it("accepts an email address or phone number exactly when a link of that kind does", () => {
    const emails = ["hello@example.com", "a+b@example.co.uk", "hello", " hello@example.com", ""];
    for (const address of emails) {
      const link = { label: "Email", to: { kind: "email", address } };
      expect(linkSchema.safeParse(link).success, address).toBe(
        isSafeLinkAddress(`mailto:${address}`),
      );
    }
    const numbers = ["(0113) 496 0000", "+44 113 496 0000", "12", "0113 496 0000 ", "0113-CAKE"];
    for (const number of numbers) {
      const link = { label: "Call", to: { kind: "phone", number } };
      expect(linkSchema.safeParse(link).success, number).toBe(isSafeLinkAddress(`tel:${number}`));
    }
  });
});

describe("the bare web address value", () => {
  const goodWeb = accepted.filter((address) => /^https?:/iu.test(address));

  it.each(goodWeb)("parses %j to exactly itself", (address) => {
    const parsed = webAddressSchema.safeParse(address);
    expect(parsed.success).toBe(true);
    expect(parsed.data).toBe(address);
  });

  it.each(refused)("refuses %s, as the allow-list does", (_name, address) => {
    if (typeof address === "string" && /^https?:/iu.test(address)) {
      expect(webAddressSchema.safeParse(address).success).toBe(false);
    }
  });

  it("refuses an email or phone address, which are not web addresses", () => {
    expect(webAddressSchema.safeParse("mailto:hello@example.com").success).toBe(false);
    expect(webAddressSchema.safeParse("tel:01134960000").success).toBe(false);
  });
});

describe("the bare email address value", () => {
  it.each(["hello@example.com", "first.last+cakes@example.co.uk", "Hello@Example.com"])(
    "parses %j to exactly itself",
    (address) => {
      const parsed = emailAddressSchema.safeParse(address);
      expect(parsed.success).toBe(true);
      expect(parsed.data).toBe(address);
    },
  );

  it.each([
    "hello",
    "hello@",
    "@example.com",
    "hello@example",
    " hello@example.com",
    "hello@example.com ",
    "mailto:hello@example.com",
    "",
  ])("refuses %j", (address) => {
    expect(emailAddressSchema.safeParse(address).success).toBe(false);
  });
});

describe("a block field using a shared address value", () => {
  const schema = z.strictObject({
    site: field(webAddressSchema, { label: "Booking page", help: "B." }),
    inbox: field(emailAddressSchema, { label: "Inbox", help: "I." }),
  });

  it("passes the field check", () => {
    expect(findFieldProblems(schema)).toEqual([]);
  });

  it("is described as an address, with its label and length limit", () => {
    expect(describeFields(schema)).toEqual([
      {
        key: "site",
        path: ["site"],
        kind: "webAddress",
        optional: false,
        label: "Booking page",
        help: "B.",
        maxLength: 2000,
      },
      {
        key: "inbox",
        path: ["inbox"],
        kind: "emailAddress",
        optional: false,
        label: "Inbox",
        help: "I.",
        maxLength: 254,
      },
    ]);
    expect(describeFieldAt(schema, ["site"])?.kind).toBe("webAddress");
    const json = toLabelledJsonSchema(schema) as {
      properties: Record<string, { kind?: string; format?: string }>;
    };
    expect(json.properties.site).toMatchObject({ kind: "webAddress", format: "uri" });
    expect(json.properties.inbox).toMatchObject({ kind: "emailAddress", format: "email" });
  });

  it("parses to exactly what was written, and names the field when it is wrong", () => {
    const value = { site: "HTTPS://Example.com/Book#Friday", inbox: "Orders@Example.com" };
    expect(parseWith(schema, value, "section")).toEqual({ ok: true, value });
    expect(parseWith(schema, { ...value, site: " https://example.com" }, "section")).toMatchObject({
      ok: false,
      error: [{ path: ["site"], field: "Booking page" }],
    });
  });

  it("validates in a toy block's section", () => {
    const section = {
      id: "sec_f",
      block: "test-baseboard",
      layout: "plain",
      props: { note: "", messagesTo: "hello@example.com", bookingPage: "https://example.com/a" },
    };
    expect(validateSection(section, testRegistry, { placement: "footer" })).toEqual({
      ok: true,
      value: section,
    });
    expect(
      validateSection(
        { ...section, props: { ...section.props, bookingPage: "javascript:alert(1)" } },
        testRegistry,
      ),
    ).toMatchObject({ ok: false, error: { code: "invalid-props", path: ["bookingPage"] } });
  });
});

describe("an address with a host that is hard to read", () => {
  it("is refused promptly, however long the text", () => {
    const hostile = [
      `https://${"a.".repeat(500_000)}!`,
      `https://${"a".repeat(1_000_000)}!`,
      `https://${"a-.".repeat(333_333)}1`,
      `https://${"1.".repeat(500_000)}x!`,
      `https://${"a.1".repeat(333_333)}!`,
      `https://a.example/${"a".repeat(1_000_000)} `,
      `https://[${":".repeat(1_000_000)}`,
    ];
    const started = Date.now();
    for (const address of hostile) {
      expect(isSafeLinkAddress(address)).toBe(false);
      expect(webAddressSchema.safeParse(address).success).toBe(false);
    }
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("is accepted when it is a name in letters of another alphabet: lookalike letters are not detected", () => {
    // The first letter is Cyrillic. Documented as not detected.
    expect(isSafeLinkAddress("https://\u0430pple.com")).toBe(true);
  });
});

describe("one wrong address, one problem", () => {
  /** The problems validateSection gives a toy section, through a link and a bare address. */
  const problemsOf = (
    block: "test-showcase" | "test-baseboard",
    props: Record<string, unknown>,
  ) => {
    const base =
      block === "test-showcase"
        ? {
            heading: "Hello",
            body: "",
            picture: { alt: "A cake" },
            style: { spacing: "normal", highlight: false },
            side: "left",
          }
        : { note: "" };
    const result = validateSection(
      {
        id: "sec_one",
        block,
        layout: block === "test-showcase" ? "split" : "plain",
        props: { ...base, ...props },
      },
      testRegistry,
    );
    return result.ok ? [] : result.error.problems;
  };
  const button = (to: Record<string, unknown>, label = "Go") => ({ action: { label, to } });

  it.each([
    "example.com",
    "www.example.com",
    "http//example.com",
    "ftp://example.com",
    "javascript:alert(1)",
    "https://example.com/a b",
    "https://localhost",
  ])("gives one problem for %j, in a link and in a bare web address", (address) => {
    const inLink = problemsOf("test-showcase", button({ kind: "url", href: address }));
    expect(inLink).toHaveLength(1);
    expect(inLink[0]).toMatchObject({ code: "not-allowed", path: ["action", "to", "href"] });
    const bare = problemsOf("test-baseboard", { bookingPage: address });
    expect(bare).toHaveLength(1);
    expect(bare[0]).toMatchObject({
      code: "not-allowed",
      path: ["bookingPage"],
      field: "Booking page",
    });
  });

  it.each(["hello", "hello@example", "hello @example.com", "mailto:hello@example.com"])(
    "gives one problem for the email address %j, in a link and in a bare email address",
    (address) => {
      expect(problemsOf("test-showcase", button({ kind: "email", address }))).toHaveLength(1);
      expect(problemsOf("test-baseboard", { messagesTo: address })).toHaveLength(1);
    },
  );

  it.each(["12", "call 0113 496 0000", "0113 496 0000 ", "0113-CAKE"])(
    "gives one problem for the phone number %j in a link",
    (number) => {
      expect(problemsOf("test-showcase", button({ kind: "phone", number }))).toHaveLength(1);
    },
  );

  it("gives one problem for empty link text", () => {
    expect(problemsOf("test-showcase", button({ kind: "page", pageId: "pg_menu" }, ""))).toEqual([
      expect.objectContaining({ code: "too-short", path: ["action", "label"] }),
    ]);
  });
});

describe("a hand-written address check", () => {
  /** The problems the field check reports for one labelled field. */
  const problemsFor = (schema: z.ZodType) =>
    findFieldProblems(z.strictObject({ x: field(schema, { label: "X", help: "X." }) })).map(
      (problem) => problem.problem,
    );

  it("is refused, with a reason that names the shared value to use", () => {
    // Built exactly as the shared value is, but not the shared value.
    const copied = z
      .string()
      .max(2000)
      .regex(/^https?:\/\/[^\s]+$/u)
      .check(z.httpUrl());
    for (const schema of [copied, z.string().max(99).url(), z.httpUrl(), z.url()]) {
      expect(problemsFor(schema).join(" ")).toContain(
        "use the shared web address value (webAddressSchema)",
      );
    }
    for (const schema of [
      z.email(),
      z.string().max(99).email(),
      z.string().max(99).check(z.email()),
    ]) {
      expect(problemsFor(schema).join(" ")).toContain(
        "use the shared email address value (emailAddressSchema)",
      );
    }
  });

  it("is not taken for the shared value because it inherits its mark", () => {
    const withParent = <T extends z.ZodType>(schema: T, parent: z.ZodType): T => {
      (schema._zod as { parent?: unknown }).parent = parent;
      return schema;
    };
    const kindIn = (schema: z.ZodType) =>
      describeFields(z.strictObject({ x: field(schema, { label: "X", help: "X." }) }))[0]?.kind;
    const def = webAddressSchema._zod.def;
    // Each keeps the shared value's mark through its parent, as Zod's clone API allows.
    const fewer = webAddressSchema.clone(
      { ...def, checks: (def.checks ?? []).slice(0, 2) },
      { parent: true },
    );
    const reordered = webAddressSchema.clone(
      { ...def, checks: [...(def.checks ?? [])].reverse() },
      { parent: true },
    );
    const coerced = webAddressSchema.clone({ ...def, coerce: true }, { parent: true });
    const inheriting = withParent(z.string().max(9), webAddressSchema);
    for (const schema of [fewer, reordered, coerced, inheriting]) {
      expect(readFieldMeta(schema).kind).toBe("webAddress");
      expect(kindIn(schema)).toBe("text");
    }
    // Coercion is read from the definition Zod parses with, not the writable .def.
    const coercedBehind = webAddressSchema.clone({ ...def, coerce: true }, { parent: true });
    Object.defineProperty(coercedBehind, "def", { value: def });
    // Not through field(), whose copy would have a .def of its own.
    expect(describeFields(z.strictObject({ x: coercedBehind }))[0]?.kind).toBe("text");
    expect(problemsFor(coerced)).toContain(
      "converts other kinds of value into this one (coercion); use the plain kind, such as z.string() or z.number()",
    );
    expect(problemsFor(reordered).join(" ")).toContain("webAddressSchema");
    // The shared value and its accepted copies are still taken for it.
    for (const schema of [
      webAddressSchema,
      webAddressSchema.max(100),
      webAddressSchema.refine((address) => address !== "https://example.com", "Not that one."),
      field(webAddressSchema, {
        label: "W",
        help: "W.",
        start: "https://a.example",
      }).exactOptional(),
    ]) {
      expect(kindIn(schema)).toBe("webAddress");
    }
    expect(kindIn(withParent(z.string().max(9), emailAddressSchema))).toBe("text");
    expect(kindIn(emailAddressSchema.max(100))).toBe("emailAddress");
  });

  it("added after the shared value's own checks is judged like any text's", () => {
    expect(problemsFor(webAddressSchema.trim())).toEqual([
      "rewrites the value as it is read (such as trimming spaces or changing capitals); use .regex() or .refine() with a message to refuse such text instead",
    ]);
    expect(problemsFor(emailAddressSchema.refine((address) => address !== "x"))).toEqual([
      "has a rule with no message of its own to show when it fails; use .refine() with a message",
    ]);
  });
});
