/** The generic furniture catalog, default wall heights and colour swatches, from the Zimmer 1 artifact. */
import type { FurnitureKind } from "../../shared/plan.ts";

export interface CatalogItem {
  kind: FurnitureKind;
  name: string;
  /** Width, depth, height in metres. */
  w: number;
  d: number;
  h: number;
  color: string;
}

export interface CatalogCategory {
  name: string;
  items: CatalogItem[];
}

type Row = [FurnitureKind, string, number, number, number, string];
const cat = (name: string, rows: Row[]): CatalogCategory => ({
  name,
  items: rows.map(([kind, n, w, d, h, color]) => ({ kind, name: n, w, d, h, color })),
});

export const CATS: CatalogCategory[] = [
  cat("Beds & sleeping", [
    ["bed", "Bed 90", 0.9, 2.0, 0.9, "#9a7452"],
    ["bed", "Bed 140", 1.4, 2.0, 0.9, "#9a7452"],
    ["bed", "Bed 160", 1.6, 2.0, 0.9, "#9a7452"],
    ["bed", "Bed 180", 1.8, 2.0, 0.9, "#9a7452"],
    ["bed", "Low platform bed 160", 1.6, 2.0, 0.6, "#b08a62"],
    ["sofa", "Daybed 90", 2.0, 0.9, 0.75, "#b9604a"],
    ["nightstand", "Nightstand", 0.45, 0.4, 0.5, "#d9cdb8"],
    ["nightstand", "Nightstand slim", 0.35, 0.3, 0.55, "#d9cdb8"],
  ]),
  cat("Storage", [
    ["wardrobe", "Wardrobe", 1.5, 0.6, 2.2, "#f2f0ea"],
    ["wardrobe", "Wardrobe low", 1.0, 0.6, 1.6, "#f2f0ea"],
    ["rail", "Clothes rail", 1.0, 0.45, 1.6, "#3a3a3a"],
    ["dresser", "Dresser", 1.2, 0.5, 0.85, "#d9cdb8"],
    ["dresser", "Tall chest of drawers", 0.8, 0.45, 1.2, "#d9cdb8"],
    ["shelf", "Shelf tall", 0.8, 0.35, 1.9, "#efe9df"],
    ["shelf", "Shelf low", 0.8, 0.35, 0.8, "#efe9df"],
    ["shelf", "Cube shelf 4×4", 1.47, 0.39, 1.47, "#efe9df"],
    ["shelf", "Cube shelf 2×4 (lying)", 1.47, 0.39, 0.77, "#efe9df"],
    ["box", "Sideboard", 1.6, 0.4, 0.75, "#8a6a4a"],
    ["box", "Storage bench", 1.0, 0.4, 0.45, "#c9a27a"],
    ["box", "Laundry basket", 0.4, 0.35, 0.6, "#b9a58c"],
  ]),
  cat("Seating", [
    ["sofa", "Sofa 2-seat", 1.6, 0.85, 0.85, "#5b6470"],
    ["sofa", "Sofa 3-seat", 2.1, 0.9, 0.85, "#5b6470"],
    ["sofa", "Armchair", 0.8, 0.8, 0.85, "#5b6470"],
    ["sofa", "Lounge chair", 0.75, 0.85, 0.8, "#8a6a4a"],
    ["beanbag", "Beanbag", 0.8, 0.8, 0.6, "#b9604a"],
    ["pouf", "Pouf", 0.5, 0.5, 0.42, "#b9a58c"],
    ["box", "Bench", 1.2, 0.35, 0.45, "#c9a27a"],
    ["chair", "Desk chair", 0.65, 0.65, 1.1, "#3d3d3d"],
    ["chair", "Gaming chair", 0.7, 0.7, 1.35, "#3d3d3d"],
  ]),
  cat("Coffee tables", [
    ["table", "Coffee table 80×50", 0.8, 0.5, 0.42, "#8a6a4a"],
    ["table", "Coffee table 100×55", 1.0, 0.55, 0.4, "#8a6a4a"],
    ["table", "Coffee table 120×60", 1.2, 0.6, 0.4, "#8a6a4a"],
    ["table", "Low coffee table 120×70", 1.2, 0.7, 0.32, "#c9a27a"],
    ["rtable", "Round coffee table Ø60", 0.6, 0.6, 0.42, "#8a6a4a"],
    ["rtable", "Round coffee table Ø80", 0.8, 0.8, 0.4, "#c9a27a"],
    ["rtable", "Round coffee table Ø90", 0.9, 0.9, 0.36, "#3d3d3d"],
    ["rtable", "Nesting side table Ø45", 0.45, 0.45, 0.5, "#3d3d3d"],
    ["box", "Storage ottoman / table 90×60", 0.9, 0.6, 0.42, "#b9a58c"],
    ["table", "Floor table 100×60 (low)", 1.0, 0.6, 0.3, "#c9a27a"],
  ]),
  cat("Tables & desks", [
    ["desk", "Desk 120", 1.2, 0.6, 0.75, "#c9a27a"],
    ["desk", "Desk 140", 1.4, 0.7, 0.75, "#c9a27a"],
    ["desk", "Desk 160", 1.6, 0.8, 0.75, "#c9a27a"],
    ["desk", "Standing desk (up)", 1.6, 0.8, 1.1, "#c9a27a"],
    ["table", "Side table", 0.45, 0.45, 0.55, "#8a6a4a"],
    ["table", "Dining table 120", 1.2, 0.8, 0.75, "#c9a27a"],
  ]),
  cat("TV & media", [
    ["tv", 'TV 55" on stand', 1.23, 0.4, 1.35, "#151515"],
    ["tvunit", 'TV 50" + low unit', 1.2, 0.4, 1.15, "#4a4a48"],
    ["wtv", 'Wall TV 43"', 0.97, 0.05, 0.56, "#151515"],
    ["wtv", 'Wall TV 55"', 1.23, 0.05, 0.71, "#151515"],
    ["wtv", 'Wall TV 65"', 1.45, 0.05, 0.83, "#151515"],
    ["ttv", 'TV 43" (on top)', 0.97, 0.22, 0.62, "#151515"],
    ["ttv", 'TV 50" (on top)', 1.12, 0.25, 0.7, "#151515"],
    ["ttv", 'TV 55" (on top)', 1.23, 0.27, 0.76, "#151515"],
    ["ttv", 'TV 65" (on top)', 1.45, 0.3, 0.89, "#151515"],
    ["box", "TV bench (low)", 1.6, 0.4, 0.45, "#4a4a48"],
    ["speaker", "Speaker / soundbar (on top)", 0.6, 0.1, 0.08, "#2a2a2a"],
  ]),
  cat("Lighting", [
    ["lamp", "Floor lamp", 0.4, 0.4, 1.6, "#d79a5c"],
    ["lamp", "Reading lamp (tall)", 0.35, 0.35, 1.4, "#d79a5c"],
    ["tlamp", "Table lamp (on top)", 0.25, 0.25, 0.45, "#d79a5c"],
    ["tlamp", "Desk lamp (on top)", 0.18, 0.18, 0.4, "#d79a5c"],
    ["wlamp", "Wall lamp", 0.18, 0.2, 0.25, "#d79a5c"],
  ]),
  cat("Plants & decor", [
    ["plant", "Plant large", 0.45, 0.45, 1.3, "#7d9a6a"],
    ["plant", "Plant medium", 0.35, 0.35, 0.8, "#7d9a6a"],
    ["tplant", "Small plant (on top)", 0.2, 0.2, 0.3, "#7d9a6a"],
    ["tdecor", "Books / decor (on top)", 0.3, 0.2, 0.2, "#b9604a"],
    ["mirror", "Floor mirror", 0.6, 0.05, 1.7, "#9fd3ef"],
    ["rug", "Rug 120×180", 1.8, 1.2, 0.01, "#b9a58c"],
    ["rug", "Rug 160×230", 2.3, 1.6, 0.01, "#b9a58c"],
    ["rug", "Rug 200×300", 3.0, 2.0, 0.01, "#b9a58c"],
    ["rug", "Runner 80×200", 2.0, 0.8, 0.01, "#b9a58c"],
  ]),
  cat("Pipe rails (your system)", [
    ["wrail", "Pipe rail 80 (2 wall points)", 0.8, 0.55, 1.0, "#3a3a3a"],
    ["wrail", "Pipe rail 50 (2 wall points)", 0.5, 0.55, 1.0, "#3a3a3a"],
    ["wrail2", "Pipe rail 2×80 (3 wall points)", 1.6, 0.55, 1.0, "#3a3a3a"],
    ["crail", "Angled rail 50 (wall + foot down)", 0.5, 0.5, 0.95, "#3a3a3a"],
    ["crail", "Angled rail 80 (wall + foot down)", 0.5, 0.8, 0.95, "#3a3a3a"],
  ]),
  cat("Wall-mounted", [
    ["wtv", 'Wall TV 55"', 1.23, 0.05, 0.71, "#151515"],
    ["wshelf", "Wall shelf 80", 0.8, 0.25, 0.03, "#c9a27a"],
    ["wshelf", "Wall shelf 120", 1.2, 0.25, 0.03, "#c9a27a"],
    ["wshelves", "Floating shelves ×3", 0.8, 0.22, 0.8, "#c9a27a"],
    ["wcab", "Wall cabinet", 0.8, 0.3, 0.4, "#f2f0ea"],
    ["wart", "Picture frame", 0.6, 0.03, 0.8, "#b9604a"],
    ["wmirror", "Wall mirror", 0.5, 0.03, 1.2, "#9fd3ef"],
    ["wlamp", "Wall lamp", 0.18, 0.2, 0.25, "#d79a5c"],
  ]),
  cat("Other", [["box", "Custom box", 1.0, 0.5, 1.0, "#9db4c0"]]),
];

/** Every catalog item in order. */
export const CATALOG: CatalogItem[] = CATS.flatMap((c) => c.items);

/** Default height of the bottom edge of wall-mounted pieces (metres above the floor). */
export const WZ: Partial<Record<FurnitureKind, number>> = {
  wrail: 1.05,
  wrail2: 1.05,
  crail: 1.07,
  wtv: 0.8,
  wshelf: 1.5,
  wshelves: 1.2,
  wcab: 1.5,
  wart: 1.3,
  wlamp: 1.55,
  wmirror: 0.75,
};

/** Colour swatches offered when recolouring a piece. */
export const COLORS = ["#e8e2d6", "#f2f0ea", "#d9cdb8", "#c9a27a", "#8a6a4a", "#5b6470", "#3d3d3d", "#9db4c0", "#b9604a", "#7d9a6a"];
