import { describe, expect, test } from "vitest";
import { applySuggestion, currencyFromUrl, fromSite, fromText, languageOf, nameFromTitle, sentenceFrom } from "./prefill";

describe("prefill (N9)", () => {
  test("takes the name from the title, not generic words", () => {
    expect(nameFromTitle("Atelier Lina | Céramiques faites main")).toBe("Atelier Lina");
    expect(nameFromTitle("Lumina Candles - Home")).toBe("Lumina Candles");
    expect(nameFromTitle("Home")).toBe("");
  });

  test("finds a describing sentence and skips cookie banners", () => {
    const text = "Menu\nWe use cookies to improve your experience on this site.\nWe make handmade candles in Lyon. Shipped all over Europe. Since 2019.";
    expect(sentenceFrom(text)).toBe("We make handmade candles in Lyon. Shipped all over Europe. Since 2019.");
  });

  test("guesses currency and language", () => {
    expect(currencyFromUrl("https://www.lina.tn/about")).toBe("TND");
    expect(currencyFromUrl("https://lina.com")).toBeUndefined();
    expect(languageOf("fr-FR".slice(0, 2), "")).toBe("fr");
    expect(languageOf("", "Nous faisons des bols pour les restaurants et une boutique")).toBe("fr");
  });

  test("reads a site", () => {
    const s = fromSite({ url: "https://lina.ma/", title: "Accueil", siteName: "Atelier Lina", description: "Céramiques faites main pour les cafés de Rabat.", language: "fr", text: "" });
    expect(s).toEqual({ name: "Atelier Lina", sentence: "Céramiques faites main pour les cafés de Rabat.", language: "fr", currency: "MAD", source: "https://lina.ma/" });
  });

  test("reads a file or spoken words", () => {
    expect(fromText("# Lumina Candles\n\nWe sell handmade candles on Instagram and at markets.", "about.md").name).toBe("Lumina Candles");
    const spoken = fromText("I repair bikes in my garage and sell used ones", "voice");
    expect(spoken.name).toBeUndefined();
    expect(spoken.sentence).toBe("I repair bikes in my garage and sell used ones");
  });

  test("applies only what the owner kept", () => {
    const s = { name: "A", sentence: "I sell handmade candles on Instagram.", currency: "TND", source: "x" };
    expect(applySuggestion(s, { sentence: true, currency: false })).toEqual({ sentence: s.sentence, pack: "shop-online" });
  });
});
