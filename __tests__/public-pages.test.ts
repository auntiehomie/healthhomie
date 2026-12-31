import { expect, jest, test } from "@jest/globals";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { ABOUT_URL, ProductIntro } from "../components/auth/ProductIntro";

const { renderToStaticMarkup } = jest.requireActual<{
  renderToStaticMarkup: (element: React.ReactNode) => string;
}>("react-dom/server");
jest.mock("react-native", () => ({
  Text: "span",
  View: "div",
  Linking: { openURL: jest.fn() },
}));
jest.mock("../lib/theme/ThemeContext", () => ({
  useTheme: () => ({ colors: {} }),
}));

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
/** Plain HTML pages in public/, served without signing in. */
const STATIC_PAGES = [
  "about",
  "oura-food-journal",
  "fitbit-food-journal",
  "photo-food-journal",
];

test("sign-in explains the product and links to the public page", () => {
  expect(renderToStaticMarkup(React.createElement(ProductIntro))).toContain(
    "See how it works",
  );
  expect(
    existsSync(join(root, "public", `${new URL(ABOUT_URL).pathname}.html`)),
  ).toBe(true);
});

test("links on the public page and in the sitemap lead to pages signed-out visitors can open", () => {
  const layout = read("app/_layout.tsx");
  const publicRoutes = /const publicRoutes = \[([^\]]+)\]/.exec(layout)![1];
  const links = STATIC_PAGES.flatMap((page) => [
    ...read(`public/${page}.html`).matchAll(/<a [^>]*href="\/([^"]+)"/g),
  ]).map((match) => match[1]);
  const listed = [
    ...read("public/sitemap.xml").matchAll(
      /<loc>https:\/\/howdymornin\.io\/([^<]+)</g,
    ),
  ].map((match) => match[1]);
  expect(links.length).toBeGreaterThan(4);
  for (const path of [...links, ...listed].filter(
    (path) => !STATIC_PAGES.includes(path),
  )) {
    expect(existsSync(join(root, "app", `${path}.tsx`))).toBe(true);
    expect(publicRoutes).toContain(`"${path.split("/")[0]}"`);
  }
});

test("each guide page has its own address, title and description, and is in the sitemap", () => {
  const sitemap = read("public/sitemap.xml");
  for (const page of STATIC_PAGES) {
    const html = read(`public/${page}.html`);
    expect(html).toContain(
      `<link rel="canonical" href="https://howdymornin.io/${page}" />`,
    );
    expect(html).toMatch(/<title>[^<]+<\/title>/);
    expect(html).toMatch(/<meta name="description" content="[^"]+" \/>/);
    expect(sitemap).toContain(`<loc>https://howdymornin.io/${page}</loc>`);
  }
  const about = read("public/about.html");
  expect(about).toContain('href="/oura-food-journal"');
  expect(about).toContain('href="/fitbit-food-journal"');
  expect(about).toContain('href="/photo-food-journal"');
});

test("the public page describes the app to search engines, and app pages say what it is", () => {
  const about = read("public/about.html");
  const ld = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(
    about,
  );
  expect(ld).not.toBeNull();
  const data = JSON.parse(ld![1]);
  expect(data["@type"]).toBe("WebApplication");
  expect(data).not.toHaveProperty("offers");
  expect(data).not.toHaveProperty("aggregateRating");
  const shell = read("app/+html.tsx");
  expect(shell).toContain(
    "<title>Howdy Morning: food journal and energy planner</title>",
  );
  expect(shell).toContain("Oura or Fitbit");
});

test("every screen with a header has a readable title, not its file name", () => {
  const layout = read("app/_layout.tsx");
  const screens = readdirSync(join(root, "app"), { recursive: true })
    .map(String)
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => file.replace(/(\.web)?\.tsx$/, ""))
    .filter((name) => !/^\(tabs\)|^[_+]|\/_/.test(name));
  expect(screens).toContain("legal/privacy");
  for (const name of screens) {
    const entry = new RegExp(
      `<Stack\\.Screen\\s+name="${name}"\\s+options=\\{\\{([^}]*)\\}\\}`,
    ).exec(layout);
    expect([name, entry?.[1]]).toEqual([
      name,
      expect.stringMatching(/\btitle: "/),
    ]);
  }
});
