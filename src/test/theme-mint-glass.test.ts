import { describe, expect, it } from "vitest";
import { THEME_PALETTES, type ColorPalette } from "../lib/theme";

describe("Mint Glass theme", () => {
  it("registra Mint Glass mantendo os temas existentes", () => {
    const ids = THEME_PALETTES.map((p) => p.id);
    expect(ids).toEqual(
      expect.arrayContaining(["pastel", "blue", "mint", "lavender", "dark", "mint-glass"]),
    );
    expect(ids.length).toBe(new Set(ids).size);
  });

  it("usa verde sálvia e gradiente sálvia nos tokens de preview", () => {
    const mintGlass = THEME_PALETTES.find((p) => p.id === ("mint-glass" as ColorPalette));
    expect(mintGlass?.preview.primary.toUpperCase()).toBe("#4D7C55");
    expect(mintGlass?.preview.bg.toUpperCase()).toBe("#EBF3EC");
    expect(mintGlass?.name).toBe("Mint Glass");
  });
});
