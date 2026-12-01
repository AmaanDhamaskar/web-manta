// The header contents M2-T01's reviewers measured (round 3), regenerated here so
// the browser scan can check the header against the same contents: 260 picked
// to sit just either side of the old estimate's three thresholds (1 to 8 links,
// names of 2 to 60 letters, logos of four shapes or still to add, with and
// without a button, in Latin, capitals, W and M, digits, Japanese, Korean,
// Arabic, Hindi, Thai, emoji and mixtures), the longest contents the fields
// allow, and 20 typical small-business headers. The generator, its seed and the
// old estimate it picks with are the reviewers' own, so the contents are theirs
// exactly; the old estimate is only how they were picked.

/** A header's content, as the sample page takes it. */
export interface HeaderContent {
  name: string;
  logo?: { assetId?: string; alt: string; wanted?: string };
  menu: { label: string; to: { kind: "url"; href: string } }[];
  menuButton: string;
  action?: { label: string; to: { kind: "phone"; number: string } };
}

export interface HeaderCase {
  id: string;
  layout: "simple" | "centred";
  props: HeaderContent;
  typical: boolean;
}

/** The logos' shapes, by the sample site's picture ids (`sampleAssets`). */
const logoShapes: Record<string, { width: number; height: number }> = {
  ast_wide: { width: 4000, height: 200 },
  ast_tall: { width: 200, height: 1000 },
  ast_square: { width: 500, height: 500 },
  ast_logo: { width: 360, height: 120 },
};

const family = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}";

const pools: Record<string, string[]> = {
  lower: [
    "home",
    "menu",
    "about us",
    "find us",
    "gallery",
    "cakes",
    "visit",
    "contact",
    "opening hours",
    "prices",
    "book a table",
    "wholesale",
    "our story",
    "news",
    "shop",
  ],
  title: [
    "Home",
    "Menu",
    "About us",
    "Find us",
    "Gallery",
    "Cake orders",
    "Visit",
    "Contact",
    "Opening hours",
    "Prices",
    "Book a table",
    "Wholesale",
    "Our story",
    "News",
    "Shop",
    "Services",
    "Reviews",
    "Blog",
  ],
  caps: [
    "HOME",
    "OUR MENU",
    "CAKE ORDERS",
    "ABOUT US",
    "FIND US",
    "GALLERY",
    "CONTACT",
    "PRICES",
    "BOOK NOW",
    "WHOLESALE",
  ],
  w: [
    "Weddings",
    "WWW",
    "Wow Wednesdays",
    "MWM",
    "Women's wear",
    "WWWWWWWW",
    "Mmmm",
    "Workshops",
    "Windows",
  ],
  digits: ["2024 Menu", "0113 496 0000", "24/7", "Top 10", "100% Vegan", "Since 1987", "3 for 2"],
  ja: [
    "ホーム",
    "メニュー",
    "ケーキのご注文",
    "私たちについて",
    "アクセス",
    "お問い合わせ",
    "ギャラリー",
    "営業時間",
  ],
  ko: ["홈", "메뉴", "케이크 주문", "회사 소개", "오시는 길", "갤러리", "문의하기", "영업시간"],
  ar: ["الرئيسية", "القائمة", "طلب كعكة", "من نحن", "اتصل بنا", "المعرض", "ساعات العمل"],
  hi: ["होम", "मेनू", "केक ऑर्डर", "हमारे बारे में", "संपर्क करें", "गैलरी", "समय"],
  th: ["หน้าแรก", "เมนู", "สั่งเค้ก", "เกี่ยวกับเรา", "ติดต่อเรา", "แกลเลอรี", "เวลาทำการ"],
  emoji: [
    "🍰 Cakes",
    "☕ Coffee",
    "🎂🎂🎂",
    `${family} Family`,
    "🇬🇧 English",
    "🥐🥖🥯",
    "⭐⭐⭐⭐⭐",
    "🎉",
  ],
  mixed: [
    "Café Ünïcode",
    "Menu メニュー",
    "Über uns",
    "Ação",
    "Ølbar",
    "Crème brûlée",
    "Ğüşç",
    "Menu 메뉴",
  ],
};

const names: Record<string, string[]> = {
  lower: ["ty", "the corner bakery", "kirkstall crumb", "bob's plumbing and heating services"],
  title: [
    "Ty",
    "Joe's",
    "Kirkstall Crumb",
    "Leeds Lawn and Garden Care",
    "The Kirkstall Crumb Bakery",
    "Smith & Daughters Family Solicitors",
    "The Kirkstall Crumb Bakery and Celebration Cake Shop",
    "Siop Goffi a Becws Teuluol Llanfair-ym-Muallt ger yr Afon Wy",
  ],
  caps: ["ABC", "KIRKSTALL CRUMB", "THE KIRKSTALL CRUMB BAKERY", "MWM MOTORS"],
  w: [
    "WWW",
    "Wim's Window Works",
    "WWWWWWWWWWWWWWWWWWWW",
    "MMMMMMMMMMMMMMM",
    "Wow Wow Wedding Wear",
  ],
  digits: ["24/7 Plumbing", "3 Bears Café", "1987 Bakehouse 0113"],
  ja: ["カークストール・クラム", "パン屋", "カークストール・クラム・ベーカリー＆ケーキショップ"],
  ko: ["커크스톨 크럼", "빵집", "커크스톨 크럼 베이커리 앤 케이크 숍"],
  ar: ["مخبز كيركستال", "مخبز", "مخبز كيركستال كرمب وكعكات الاحتفالات"],
  hi: ["कर्कस्टॉल क्रम्ब", "बेकरी", "कर्कस्टॉल क्रम्ब बेकरी और केक की दुकान"],
  th: ["เคิร์กสตอลครัมบ์", "ร้านขนม", "ร้านเบเกอรี่เคิร์กสตอลครัมบ์และเค้ก"],
  emoji: ["🍰 Crumb", "🥐 Kirkstall Crumb 🥖", "🎂🎂🎂🎂🎂"],
  mixed: ["Café Ünïcode Bäckerei", "Crème & Crumb メニュー", "Ølbar Ação"],
};

const actions: Record<string, string[]> = {
  lower: ["call us", "order a cake"],
  title: ["Call us", "Order a cake", "Book a table", "Get a free quote today"],
  caps: ["CALL US", "ORDER NOW"],
  w: ["WWWWWW", "Wow!"],
  digits: ["Call 0113 496 0000", "0800 123 4567"],
  ja: ["電話する", "ご予約"],
  ko: ["전화하기", "예약"],
  ar: ["اتصل", "اطلب الآن"],
  hi: ["कॉल करें", "ऑर्डर"],
  th: ["โทร", "สั่งเลย"],
  emoji: ["📞 Call", "🎂 Order"],
  mixed: ["Bestellen Sie", "Réserver"],
};

const scripts = Object.keys(pools);
const menuButtons = ["Menu", "MENU", "Dewislen", "メニュー", "Menüü", "القائمة"];
const logos = [
  undefined,
  undefined,
  undefined,
  "ast_wide",
  "ast_tall",
  "ast_square",
  "ast_logo",
  "missing",
];

const url = (label: string) => ({
  label,
  to: { kind: "url" as const, href: "https://example.com" },
});
const phone = (label: string) => ({
  label,
  to: { kind: "phone" as const, number: "0113 496 0000" },
});

/** The reviewers' seeded random numbers (mulberry32). */
function random(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(next: () => number, list: readonly T[]): T =>
  list[Math.floor(next() * list.length)] as T;

/** M2-T01's estimate of the row, in rem, as the reviewers picked contents with. */
function oldRow(layout: string, props: HeaderContent): number {
  const wide =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u30ff\uff00-\uffef]/u;
  const character = (letter: string) => {
    if (wide.test(letter)) return 1;
    if (letter === "W" || letter === "M") return 0.88;
    if (letter === "w" || letter === "m") return 0.74;
    if (/\s/u.test(letter)) return 0.28;
    if (/[\p{Lu}\p{Nd}]/u.test(letter)) return 0.66;
    return 0.53;
  };
  const text = (words: string) => [...words].reduce((sum, letter) => sum + character(letter), 0);
  const logo = props.logo;
  const shape = logo?.assetId === undefined ? undefined : logoShapes[logo.assetId];
  const logoWidth = logo
    ? shape
      ? Math.min(12, (2.75 * shape.width) / shape.height)
      : 9
    : undefined;
  const links =
    props.menu.reduce((sum, link) => sum + text(link.label) * 1.125, 0) +
    Math.max(0, props.menu.length - 1) * 1.25;
  const button = props.action ? text(props.action.label) * 1.125 * 1.05 + 3 + 1.25 : 0;
  const home = layout === "centred" ? 0 : (logoWidth ?? text(props.name) * 1.5 * 1.05) + 1.25;
  return (links + button + home) * 1.15;
}

function randomContent(next: () => number) {
  const script = pick(next, scripts);
  const mix = next() < 0.25;
  const layout: "simple" | "centred" = next() < 0.5 ? "simple" : "centred";
  const count = 1 + Math.floor(next() * 8);
  const from = (table: Record<string, string[]>) => table[mix ? pick(next, scripts) : script] ?? [];
  const labels = Array.from({ length: count }, () => pick(next, from(pools)));
  const name = pick(next, from(names));
  const logo = pick(next, logos);
  const action = next() < 0.55 ? pick(next, from(actions)) : undefined;
  const props: HeaderContent = {
    name,
    ...(logo
      ? {
          logo:
            logo === "missing" ? { alt: "", wanted: "Your logo" } : { assetId: logo, alt: name },
        }
      : {}),
    menu: labels.map(url),
    menuButton: pick(next, menuButtons),
    ...(action ? { action: phone(action) } : {}),
  };
  return { script: mix ? `mix-${script}` : script, layout, props };
}

const repeat = (text: string, length: number) =>
  text.repeat(Math.ceil(length / text.length)).slice(0, length);

/** The 260 contents either side of the old thresholds, and the longest the fields allow. */
function pickedCases(): HeaderCase[] {
  const next = random(20261201);
  const buckets = new Map<string, number>();
  const cases: HeaderCase[] = [];
  for (let index = 0; index < 400000 && cases.length < 260; index += 1) {
    const content = randomContent(next);
    const row = oldRow(content.layout, content.props);
    for (const threshold of [41, 57, 65]) {
      let side: "below" | "above" | undefined;
      if (row <= threshold && row > threshold * 0.94) side = "below";
      else if (row > threshold && row <= threshold * 1.06) side = "above";
      if (!side) continue;
      const kind = content.script.replace(/^mix-.*/u, "mix");
      const key = `${content.layout}-${threshold}-${side}-${kind}`;
      const taken = buckets.get(key) ?? 0;
      if (taken >= (kind === "mix" ? 6 : 3)) continue;
      buckets.set(key, taken + 1);
      cases.push({
        id: `t${threshold}${side[0] ?? ""}-${content.layout}-${content.script}-${cases.length}`,
        layout: content.layout,
        props: content.props,
        typical: false,
      });
      break;
    }
  }
  for (const layout of ["simple", "centred"] as const) {
    const extreme = (id: string, props: HeaderContent) =>
      cases.push({ id: `${id}-${layout}`, layout, props, typical: false });
    extreme("max", {
      name: repeat("Kirkstallcrumbbakery", 60),
      menu: Array.from({ length: 8 }, (_, index) =>
        url(repeat(["Wholesaleandcatering", "Celebrationcakeorders"][index % 2] ?? "", 80)),
      ),
      menuButton: repeat("Menu", 20),
      action: phone(repeat("hello@kirkstallcrumbbakery.co.uk", 80)),
    });
    extreme("maxW", {
      name: repeat("W", 60),
      menu: Array.from({ length: 8 }, () => url(repeat("W", 80))),
      menuButton: repeat("W", 20),
      action: phone(repeat("W", 80)),
    });
    extreme("maxJa", {
      name: repeat("カークストール", 60),
      menu: Array.from({ length: 8 }, () => url(repeat("ケーキのご注文", 80))),
      menuButton: repeat("メニュー", 20),
      action: phone(repeat("電話する", 80)),
    });
    extreme("emoji80", {
      name: repeat("🍰", 30),
      menu: Array.from({ length: 3 }, () => url(repeat("🎂", 20))),
      menuButton: "Menu",
      action: phone(repeat("📞", 10)),
    });
    extreme("one-short", { name: "Ty", menu: [url("Home")], menuButton: "Menu" });
    extreme("wlogo", {
      name: "Kirkstall Crumb",
      logo: { assetId: "ast_wide", alt: "Kirkstall Crumb" },
      menu: ["Home", "Menu", "About", "Contact"].map(url),
      menuButton: "Menu",
      action: phone("Call us"),
    });
  }
  return cases;
}

/** Typical small-business headers: a name, its menu, its button. */
export const typicalHeaders: readonly (readonly [string, readonly string[], string | undefined])[] =
  [
    ["Joe's Plumbing", ["Home", "Services", "About", "Contact"], "Call now"],
    ["Kirkstall Crumb", ["Home", "Menu", "Cake orders", "About us", "Find us"], "Order a cake"],
    [
      "The Kirkstall Crumb Bakery",
      ["Home", "Menu", "Cake orders", "About us", "Find us"],
      "Order a cake",
    ],
    ["Bella Vista Trattoria", ["Menu", "Book a table", "Our story", "Contact"], "Book a table"],
    [
      "Smith & Daughters Solicitors",
      ["Home", "Services", "Our team", "Fees", "Contact"],
      "Call 0113 496 0000",
    ],
    [
      "Green Thumb Gardening",
      ["Home", "Services", "Gallery", "Reviews", "Contact"],
      "Get a free quote",
    ],
    ["Studio Flow Yoga", ["Classes", "Timetable", "Prices", "Teachers", "Contact"], "Book a class"],
    ["Paws & Claws Dog Grooming", ["Home", "Prices", "Gallery", "Contact"], "Book now"],
    ["Kirkstall Crumb", ["Home", "About", "Contact"], undefined],
    ["Kirkstall Crumb", ["Home", "About", "Contact"], "Call us"],
    ["The Cosy Corner Café", ["Home", "Menu", "Opening hours", "Find us"], undefined],
    [
      "Leeds Lawn and Garden Care",
      ["Home", "Lawn care", "Hedges", "Patios", "Reviews", "Contact"],
      "Get a quote",
    ],
    ["Hair by Hannah", ["Home", "Prices", "Book"], "Call 07700 900123"],
    [
      "Dr Patel Dental Practice",
      ["Home", "Treatments", "Prices", "New patients", "Team", "Contact"],
      "Book an appointment",
    ],
    [
      "Morley Motors MOT & Servicing",
      ["Home", "Servicing", "MOT", "Repairs", "Contact"],
      "Call 0113 496 0000",
    ],
    ["Smith & Daughters Family Solicitors", ["Home", "About", "Contact"], "Call 0113 496 0000"],
    [
      "The Kirkstall Crumb Bakery and Celebration Cake Shop",
      ["Home", "Menu", "Contact"],
      "Order a cake",
    ],
    ["Morley Motors MOT & Servicing", ["Servicing", "MOT", "Contact"], "Call 0113 496 0000"],
    [
      "Joe's Plumbing",
      ["Home", "Boilers", "Bathrooms", "Emergencies", "Reviews", "Contact"],
      "Call now",
    ],
    [
      "Kirkstall Crumb",
      ["Home", "Menu", "Cake orders", "About us", "Find us", "Blog"],
      "Order a cake",
    ],
  ];

/** The typical headers in both layouts. */
export const typicalCases: readonly HeaderCase[] = typicalHeaders.flatMap(
  ([name, links, action], index) =>
    (["simple", "centred"] as const).map((layout) => ({
      id: `typ${index}-${layout}`,
      layout,
      typical: true,
      props: {
        name,
        menu: links.map(url),
        menuButton: "Menu",
        ...(action ? { action: phone(action) } : {}),
      },
    })),
);

/** Every content the reviewers measured: the picked ones, the longest, and the typical. */
export const reviewerCases: readonly HeaderCase[] = [...pickedCases(), ...typicalCases];
