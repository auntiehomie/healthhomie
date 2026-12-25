import { expect, jest, test } from "@jest/globals";
import { existsSync, readFileSync } from "node:fs";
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
  const links = [
    ...read("public/about.html").matchAll(/<a [^>]*href="\/([^"]+)"/g),
  ].map((match) => match[1]);
  const listed = [
    ...read("public/sitemap.xml").matchAll(
      /<loc>https:\/\/howdymornin\.io\/([^<]+)</g,
    ),
  ].map((match) => match[1]);
  expect(links.length).toBeGreaterThan(4);
  for (const path of [...links, ...listed].filter((path) => path !== "about")) {
    expect(existsSync(join(root, "app", `${path}.tsx`))).toBe(true);
    expect(publicRoutes).toContain(`"${path.split("/")[0]}"`);
  }
});
