import {
  Archive,
  ArrowUpCircle,
  AtSign,
  Blocks,
  CreditCard,
  FolderOpen,
  Gamepad2,
  Gift,
  Globe,
  History,
  Joystick,
  LayoutDashboard,
  Link2,
  Package,
  PackagePlus,
  Palette,
  Puzzle,
  Shapes,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trophy,
  Users,
} from "lucide-react";

/** The icon of each row of a server's menu, the same in the search and in the title of the page it opens. */
export const ICONS = {
  overview: LayoutDashboard,
  assistant: Sparkles,
  console: Terminal,
  files: FolderOpen,
  settings: SlidersHorizontal,
  backups: Archive,
  worlds: Globe,
  plugins: Puzzle,
  bedrockAddons: Puzzle,
  mods: Blocks,
  modpack: Package,
  minigames: Gamepad2,
  resourcepack: Palette,
  xbox: Joystick,
  links: Link2,
  billing: CreditCard,
  upgrade: ArrowUpCircle,
  addons: PackagePlus,
  access: Users,
  creator: Gift,
  summary: Trophy,
  history: History,
};
export type NavKey = keyof typeof ICONS;

/** The same for the pages that have no row in the menu. */
export const PAGE_ICONS = { ...ICONS, type: Shapes, address: AtSign };
export type PageKey = keyof typeof PAGE_ICONS;

/** The menu's groups, each with a colour of its own (data-tone in globals.css): emerald, diamond and gold. */
export type Tone = "manage" | "game" | "plan";

const GAME: PageKey[] = ["worlds", "plugins", "bedrockAddons", "mods", "modpack", "minigames", "resourcepack", "xbox", "links", "summary"];
const PLAN: PageKey[] = ["billing", "upgrade", "addons", "access", "creator", "history"];

/** The colour a page has: its group's. */
export const toneOf = (key: PageKey): Tone => (GAME.includes(key) ? "game" : PLAN.includes(key) ? "plan" : "manage");
