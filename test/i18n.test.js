import test from "node:test";
import assert from "node:assert/strict";
import ja from "../src/locales/ja.js";
import zhHant from "../src/locales/zh-Hant.js";

test("language detection, saved preference and unavailable storage", async () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const originalStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  let nextImport = 0;
  async function load(language, saved, blocked = false) {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { language } });
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: () => { if (blocked) throw new Error("Storage disabled"); return saved; },
        setItem: (key, value) => { if (blocked) throw new Error("Storage disabled"); assert.equal(key, "elink2-language"); saved = value; },
      },
    });
    return import(`../src/i18n.js?case=${nextImport++}`);
  }
  try {
    for (const [language, expected] of [
      ["zh-CN", "zh"], ["zh-SG", "zh"], ["zh-Hans", "zh"],
      ["zh-TW", "zh-Hant"], ["zh-HK", "zh-Hant"], ["zh-MO", "zh-Hant"],
      ["zh-Hant", "zh-Hant"], ["ja-JP", "ja"], ["en-US", "en"], ["fr-FR", "en"],
    ]) assert.equal((await load(language, null)).getLocale(), expected, language);
    assert.equal((await load("ja-JP", "zh-Hant")).getLocale(), "zh-Hant");
    assert.equal((await load("ja-JP", "invalid")).getLocale(), "ja");
    const blocked = await load("ja-JP", null, true);
    assert.equal(blocked.getLocale(), "ja");
    blocked.setLocale("zh-Hant");
    assert.equal(blocked.getLocale(), "zh-Hant");
    const normal = await load("en-US", null);
    for (const locale of ["zh", "zh-Hant", "ja", "en"]) {
      normal.setLocale(locale);
      assert.equal(globalThis.localStorage.getItem("elink2-language"), locale);
      assert.equal(normal.getLocale(), locale);
    }
    normal.setLocale("ja");
    assert.equal((await load("en-US", globalThis.localStorage.getItem("elink2-language"))).getLocale(), "ja");
    for (const locale of ["ja", "zh-Hant"]) {
      normal.setLocale(locale);
      assert.ok(normal.t("gameCount", { count: 3 }).includes("3"));
      assert.ok(!normal.t("gameCount", { count: 3 }).includes("{count}"));
      assert.notEqual(normal.errorText(new Error("reconnectRequired")), "unknownError");
    }
    assert.deepEqual(Object.keys(ja).sort(), Object.keys(zhHant).sort());
    assert.deepEqual(Object.keys(ja.errors).sort(), Object.keys(zhHant.errors).sort());
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
    if (originalStorage) Object.defineProperty(globalThis, "localStorage", originalStorage);
    else delete globalThis.localStorage;
  }
});
