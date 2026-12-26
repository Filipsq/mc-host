"use client";

import { startTransition, useActionState, useEffect, useState, type ComponentProps, type CSSProperties } from "react";
import Link from "next/link";
import type { Edition, Plan } from "@prisma/client";
import { createServerAction } from "../servers/actions";
import PlanPicker, { type AddonOption, type PlanOption } from "@/components/PlanPicker";
import { addonFits, addonList, type AddonId } from "@/lib/addons";
import PayBadges from "@/components/PayBadges";
import CashbillButton from "@/components/CashbillButton";
import PaymentConsent from "@/components/PaymentConsent";
import { format, type Messages } from "@/i18n/messages";
import { CURATED_PACKS, LOADER_NAMES, MODPACK_MIN_PLAN, MOD_LOADERS, isModLoader, planAtLeast, planForRam, type ModLoader } from "@/lib/modpacks";
import { MOD_DEFAULT_VERSION } from "@/lib/settings";
import { gameById, gamePluginTitles, isGameId, offeredGames, type GameId } from "@/lib/games";
import { formatPrice, planById } from "@/lib/plans";
import type { Currency } from "@/i18n/config";
import { DEFAULT_PERIOD, type PeriodDays } from "@/lib/periods";
import { PLAYER_STEPS, type RamUse } from "@/lib/ram";
import { canCrossplay, canRunNonPremium } from "@/lib/plugins";
import { EDITION_NAMES } from "@/lib/editions";
import { OTHER_GAMES, OTHER_GAME_MIN_PLAN, VALHEIM_PASSWORD_MAX, VALHEIM_PRESETS, isOtherGame } from "@/lib/otherGames";
import { SERVER_PASSWORD_MAX, TERRARIA_KINDS, TMOD_MIN_PLAN, WORLD_DIFFICULTIES, WORLD_SIZES, isTerrariaKind, type TerrariaKind } from "@/lib/terraria";
import type { Suggestion } from "@/lib/ai";
import { playersPlan } from "@/lib/planHelper";
import { Sparkles } from "lucide-react";
import AiCreator from "./AiCreator";
import "./wizard.css";
import { LoaderFields, PackFields, pickedCurseforge, versionFor, type CurseforgeOption } from "./ModFields";
import { huntFound } from "@/components/Halloween";
import { HUNT_PUMPKINS } from "@/lib/halloween";
import { CHRISTMAS_CODE } from "@/lib/christmas";

type Props = {
  title: string;
  t: Messages["server"];
  paidAddons: Messages["paidAddons"];
  terraria: Messages["terraria"];
  gameShort: Record<GameId, string>; // one line per ready game, shown on its tile
  otherGames: Messages["otherGames"];
  valheimPassword: string; // a password to start with; Valheim needs one
  initialEdition?: Edition; // Terraria, Valheim or Hytale, when picked on the home page
  settings: Messages["settings"];
  // Minecraft versions offered: per Paper game kind and per mod loader, and the numbers behind "Najnowsza".
  versions: { paper: Record<string, string[]>; loaders: Record<ModLoader, string[]>; paperLatest?: string; modsLatest?: string };
  billing: Messages["billing"];
  legal: Messages["legal"];
  plans: PlanOption[];
  addonOptions: AddonOption[];
  defaultPlan: Plan;
  chosenPlan?: Plan; // a paid plan picked in the home page's price list
  domain: string;
  money: { locale: string; currency: string };
  initialGame?: GameId; // a game or pack picked on the home page or the empty panel
  sale?: ComponentProps<typeof PlanPicker>["sale"]; // the Black Friday sale (blackFriday.ts), while it lasts
  halloween: boolean; // Halloween on the site: its game is offered (src/lib/halloween.ts)
  initialPack?: string;
  initialPackLink?: string; // a Modrinth pack picked as "another pack" from a link on the home page
  packIcons: Record<string, string | undefined>;
  cfPacks: CurseforgeOption[]; // CurseForge packs offered: the one picked on the home page first, then the popular ones
  cfPicked: boolean; // whether the first of cfPacks was picked on the home page
  curseforge: boolean; // whether CurseForge links work
  admin: boolean; // admins also get a button to make a test server without paying
  // An admin making the server on a customer's account: nothing to pay, one button.
  cashbill: boolean; // BLIK and transfers through CashBill get their own button; cards go to Stripe (method=card)
  forUser?: { id: string; banner: string; hint: string; submit: string };
  // The creator code to start with (whoever invited the user) and free Starters they earned with their own (creator.ts).
  creator: {
    t: Messages["creator"];
    code: string;
    freeStarters: number;
    discount: number;
    days: number;
    // Seasonal code, while the event lasts.
    promo?: { code: string; discount: number; hint: string; label: string };
  };
  // A gift code opened on the redeem page (gifts.ts): its plan is paid for with it.
  gift?: { code: string; plan: Plan; label: string; hint: string };
  /** Set when the AI creator is on. */
  ai?: {
    t: Messages["ai"];
    settings: Messages["settings"];
    limits: { daily: number; length: number };
    initialPrompt?: string;
    /** "Utwórz z AI": the creator is shown, and its pick comes with the paid assistant. Otherwise only a link to it. */
    open: boolean;
    assistant: { days: number; levels: { id: string; name: string; for: string; price: string }[] };
  };
};

// "Serwer Ekipy!" -> "serwer-ekipy-", while typing: Polish letters lose
// their accents and anything else an address can't have becomes one hyphen.
function toAddress(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, 32);
}

// "Serwer Ekipy" -> "serwer-ekipy"
function slugify(name: string) {
  return toAddress(name).replace(/-+$/, "");
}

export default function CreateServerForm({ title, t, paidAddons, terraria, gameShort, otherGames, valheimPassword, initialEdition, settings, versions, billing, legal, plans, addonOptions, defaultPlan, chosenPlan, domain, money, initialGame, sale, halloween, initialPack, initialPackLink, packIcons, cfPacks, cfPicked, curseforge, admin, forUser, cashbill, creator, gift, ai }: Props) {
  const [state, action, pending] = useActionState(createServerAction, {});
  const [testing, setTesting] = useState(false);
  const v = state.values ?? {};
  const [edition, setEditionState] = useState(v.edition ?? initialEdition ?? "JAVA");
  const [subdomain, setSubdomain] = useState(v.subdomain ?? "");
  const [subdomainEdited, setSubdomainEdited] = useState(!!v.subdomain);
  const [plan, setPlan] = useState<Plan>((v.plan as Plan | undefined) ?? defaultPlan);
  // The plan picked in the home page's price list: the players slider and the game never
  // go below it, until another plan is picked here.
  const [wished, setWished] = useState(chosenPlan);
  function choosePlan(id: Plan) {
    setWished(undefined);
    setPlan(id);
  }
  const [game, setGame] = useState<GameId>(isGameId(v.game) ? v.game : (initialGame ?? "survival"));
  const [pack, setPack] = useState(v.pack ?? initialPack ?? CURATED_PACKS[0].slug);
  const [name, setName] = useState(v.name ?? "");
  const [loader, setLoader] = useState<ModLoader>(isModLoader(v.loader) ? v.loader : "fabric");
  const [modVersion, setModVersion] = useState(v.modVersion ?? MOD_DEFAULT_VERSION);
  // A Paper game's version; "Najnowsza" unless the owner picks an older one.
  const [paperVersion, setPaperVersion] = useState(v.version ?? "LATEST");
  const [terrariaKind, setTerrariaKind] = useState<TerrariaKind>(isTerrariaKind(v.terrariaKind) ? v.terrariaKind : "vanilla");
  // What the AI creator picked beyond the form's own fields; sent as hidden fields.
  const [aiSettings, setAiSettings] = useState<Pick<Suggestion, "gameMode" | "difficulty" | "pvp" | "motd" | "plugins"> | null>(null);
  // Bumped by each AI suggestion so the plan picker starts from the suggested plan.
  const [aiRound, setAiRound] = useState(0);
  const [crossplay, setCrossplay] = useState(v.name === undefined || v.crossplay === "on");
  // On from the start on every new Java server (Fiq asked, 2026-11-21 and 2026-12-26); a form sent back keeps the owner's choice.
  const [nonPremium, setNonPremium] = useState(v.name === undefined || v.nonPremium === "on");
  const [stage, setStage] = useState(initialGame ? 1 : 0);
  const w = t.wizard;
  function go(next: number) {
    setStage(next);
    requestAnimationFrame(() => {
      const nav = document.getElementById("wizard-progress");
      nav?.focus({ preventScroll: true });
      nav?.scrollIntoView({block:"start"});
    });
  }
  const [addons, setAddons] = useState<AddonId[]>(addonList(v.addons?.split(",")));
  const [creatorCode, setCreatorCode] = useState(v.creatorCode ?? creator.code);
  const [freeStarter, setFreeStarter] = useState(v.freeStarter === "on" || (v.name === undefined && creator.freeStarters > 0));
  // Carry the reward through sign-up without replacing a code from a link.
  useEffect(() => {
    if (creatorCode || !creator.promo) return;
    if (creator.promo.code === CHRISTMAS_CODE) {
      try {
        const saved = localStorage.getItem("christmas-2026");
        if (saved === CHRISTMAS_CODE.toUpperCase()) setCreatorCode(saved);
      } catch { /* Manual entry still works. */ }
      return;
    }
    if (huntFound().length >= HUNT_PUMPKINS) setCreatorCode(creator.promo.code.toUpperCase());
    // Only once, on opening the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const promoTyped = !!creator.promo && creatorCode.toLowerCase().replace(/\s+/g, "") === creator.promo.code;
  // The total from the plan picker, shown on the pay button that stays on screen.
  const [period, setPeriod] = useState<PeriodDays>(DEFAULT_PERIOD);
  const [total, setTotal] = useState<string | null>(null);
  // Simultaneous players, used to recommend a plan.
  const [step, setStep] = useState(0);
  // The smallest plan the slider allows for that many players (null: no slider answer applied).
  const [floor, setFloor] = useState<Plan | null>(null);
  const [useGift, setUseGift] = useState(!!gift && (v.name === undefined || v.giftCode === gift.code));
  // Valheim and Hytale need a paid plan with enough memory: picking one moves the plan up if needed.
  function setEdition(ed: string) {
    setEditionState(ed);
    if (isOtherGame(ed as Edition)) {
      const min = OTHER_GAME_MIN_PLAN[ed as (typeof OTHER_GAMES)[number]];
      setPlan((p) => (planAtLeast(p, min) ? p : min));
    }
  }

  /** Picks the plan for the players slider and what the server runs (each defaults to what's chosen now). */
  function applyPlayers(i: number, to: { edition?: string; game?: GameId; pack?: string; terrariaKind?: TerrariaKind } = {}) {
    const ed = to.edition ?? edition;
    const g = to.game ?? game;
    const k = to.terrariaKind ?? terrariaKind;
    const java = ed === "JAVA";
    const use: RamUse =
      (java && (g === "modpack" || g === "mods")) || (ed === "TERRARIA" && k === "tmodloader")
        ? "mods"
        : java && gameById(g).plugins.length > 0
          ? "plugins"
          : "vanilla";
    const count = PLAYER_STEPS[i].max;
    const basic = use !== "mods" && !isOtherGame(ed as Edition);
    let want: Plan = basic && count <= planById("FREE").maxPlayers! ? "FREE" : playersPlan(use, count);
    // A ready game that wants more memory than that.
    const gameGb = java && g !== "modpack" ? gameById(g).ramGb : 0;
    if (gameGb > planById(want).ramGb) want = plans.find((p) => planAtLeast(p.id, want) && planById(p.id).ramGb >= gameGb)?.id ?? "MAX";
    const min = isOtherGame(ed as Edition)
      ? OTHER_GAME_MIN_PLAN[ed as (typeof OTHER_GAMES)[number]]
      : java && g === "modpack"
        ? packPlan(to.pack ?? pack)
        : ed === "TERRARIA" && k === "tmodloader"
          ? TMOD_MIN_PLAN
          : "FREE";
    if (!planAtLeast(want, min)) want = min;
    // The smallest plan from there that can be picked (the free one may be taken).
    const pick = plans.find((p) => planAtLeast(p.id, want) && !p.disabledNote)?.id ?? want;
    setStep(i);
    setFloor(want);
    const keep = gift?.plan ?? wished;
    setPlan(keep && planAtLeast(keep, want) ? keep : pick);
  }
  // On a fresh form the slider's starting answer picks the plan too (not over a gift or a form sent back).
  useEffect(() => {
    if (v.plan === undefined && !gift && !creator.freeStarters) applyPlayers(step);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Utwórz z AI": the description the assistant builds from, and whether it's bought with the server.
  const [aiTask, setAiTask] = useState("");
  const [withAssistant, setWithAssistant] = useState(false);
  const [levelId, setLevelId] = useState(ai?.assistant.levels[0].id);
  const assistant = ai && { days: ai.assistant.days, price: (ai.assistant.levels.find((l) => l.id === levelId) ?? ai.assistant.levels[0]).price };
  const assistantFits = edition === "JAVA" || edition === "BEDROCK"; // Minecraft only
  const assistantOn = !!ai?.open && !!aiTask && withAssistant && assistantFits;

  function applySuggestion(s: Suggestion, description: string) {
    setAiTask(description);
    setWithAssistant(false);
    setEdition(s.edition);
    setName(s.name);
    setSubdomain(slugify(s.name));
    setSubdomainEdited(false);
    setGame(s.game);
    if (s.pack) setPack(s.pack);
    const charged = s.edition === "JAVA" && (s.game === "mods" || s.game === "modpack");
    const minimum = s.game === "modpack" ? packPlan(s.pack ?? pack) : MODPACK_MIN_PLAN;
    const selected = charged && !planAtLeast(s.plan, minimum) ? minimum : s.plan;
    choosePlan(selected === "FREE" && plans.find(p => p.id === "FREE")?.disabledNote ? "STARTER" : selected);
    setStep(0);
    setFloor(null);
    setPeriod(DEFAULT_PERIOD);
    setAiSettings({ gameMode: s.gameMode, difficulty: s.difficulty, pvp: s.pvp, motd: s.motd, plugins: s.plugins });
    setAiRound((n) => n + 1);
  }

  const modded = edition === "JAVA" && game === "modpack";
  const mods = edition === "JAVA" && game === "mods";
  // The versions the picked Paper game offers (none: the game mode or pack decides).
  const paperChoices = edition === "JAVA" ? (versions.paper[gameById(game).kind] ?? []) : [];
  // Mods and packs too, on any version: the owner adds a login mod themselves.
  const nonPremiumOffered = mods || modded || canRunNonPremium({ edition: "JAVA", kind: gameById(game).kind });
  // Mod packs need a paid plan with enough memory for the pack, so smaller plans can't be picked for them.
  const packPlan = (slug: string) => {
    const gb = pickedCurseforge(slug, cfPacks)?.ramGb ?? CURATED_PACKS.find((p) => p.slug === slug)?.ramGb;
    return gb ? planForRam(gb) : MODPACK_MIN_PLAN;
  };
  // tModLoader needs more memory than the free plan has.
  const crossplayOffered = canCrossplay({ edition: edition as Edition, kind: mods ? loader : gameById(game).kind, version: mods ? modVersion : "LATEST" });
  const tmod = edition === "TERRARIA" && terrariaKind === "tmodloader";
  const other = isOtherGame(edition as Edition) ? (edition as (typeof OTHER_GAMES)[number]) : null;
  const minPlan = other ? OTHER_GAME_MIN_PLAN[other] : modded ? packPlan(pack) : tmod ? TMOD_MIN_PLAN : "FREE";
  const planChoices = plans.map((p) =>
    planAtLeast(p.id, minPlan) || p.disabledNote
      ? p
      : {
          ...p,
          disabledNote: other
            ? format(otherGames.planTooSmall, { game: EDITION_NAMES[other] })
            : tmod
              ? terraria.tmodNoFree
              : p.id === "FREE"
                ? t.modpackNoFree
                : t.packTooSmall,
        },
  );
  // Plans too small for the players on the slider: moving it left is the way to a smaller one.
  // The free option stays available within its actual player limit.
  const freeMax = planById("FREE").maxPlayers ?? 10;
  const freeNote = planChoices.find((p) => p.id === "FREE")?.disabledNote;
  const freeOk = PLAYER_STEPS[step].max <= freeMax && plans.some((p) => p.id === "FREE") && !freeNote;
  const choices = planChoices.filter((p) => p.id !== "FREE").map((p) =>
    floor && !p.disabledNote && !planAtLeast(p.id, floor)
      ? { ...p, disabledNote: format(t.playersTooMany, { players: PLAYER_STEPS[step].label }) }
      : p,
  );
  const planName = (id: Plan) => plans.find((p) => p.id === id)?.name ?? id;
  // How many the free plan takes at once (Fiq 2026-12-14: people saw "1–2" and thought free was only for two).

  const freeSteps = PLAYER_STEPS.filter((s) => s.max <= freeMax).length;
  // A paid plan is suggested for these players, but the free one would run them too.
  const freeFits =
    freeOk && !mods && plan !== "FREE" && PLAYER_STEPS[step].max <= freeMax && (edition !== "JAVA" || gameById(game).ramGb <= planById("FREE").ramGb);
  // A ready game that's comfortable with more memory than the chosen plan has.
  const wanted = edition === "JAVA" && !modded ? gameById(game).ramGb : 0;
  const ramLow = wanted > planById(plan).ramGb;
  // A free Starter earned with the creator code needs no payment.
  const giftPlan = !!gift && plan === gift.plan;
  const gifted = giftPlan && useGift;
  const rewarded = !gifted && plan === "STARTER" && creator.freeStarters > 0 && freeStarter;
  const paying = plan !== "FREE" && !rewarded && !gifted && !forUser;
  const c = creator.t;

  return (
    <>
    <h1>{title}</h1>
    <nav id="wizard-progress" tabIndex={-1} aria-label={title}>
      {[w.game,w.mode,w.team,w.review].map((label,i) => (
        <button key={i} type="button" disabled={i>stage} aria-current={i===stage?"step":undefined} onClick={()=>go(i)}>
          <span>{i<stage?"✓":i+1}</span>{label}
        </button>
      ))}
    </nav>
    <div hidden={stage!==0} className="wizard-ai">
    {ai && !ai.open && !forUser && (
      <p className="ai-open-link">
        <Link className="button secondary" href="?ai=1">
          <Sparkles size={18} aria-hidden /> {ai.t.openCreator}
        </Link>
        <span className="muted small">{format(ai.t.openCreatorHint, { price: ai.assistant.levels[0].price, days: ai.assistant.days })}</span>
      </p>
    )}
    {ai?.open && (
      <AiCreator
        t={ai.t}
        server={t}
        settings={ai.settings}
        planNames={Object.fromEntries(plans.map((p) => [p.id, p.name]))}
        limits={ai.limits}
        initialPrompt={ai.initialPrompt}
        onSuggestion={applySuggestion}
        onDiscardSettings={() => {setAiSettings(null);setAiTask("");setWithAssistant(false)}}
      />
    )}
    </div>
    <form
      id="server-form"
      data-stage={stage}
      onInvalidCapture={e => {
        const input = e.target as HTMLInputElement;
        if (input.closest(".wizard-mode")) go(1);
        else if (input.closest(".wizard-plans")) go(2);
      }}
      onKeyDown={e => {
        if (stage < 3 && e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
      }}
      className="new-layout"
      // `action` only serves a submit made before the page's script has loaded.
      action={action}
      onSubmit={(e) => {
        // Submitted by hand rather than through `action`, which resets the form after an
        // error and leaves the radio buttons out of step with what's shown.
        e.preventDefault();
        if (stage !== 3) return;
        // With the button pressed, so an admin's test button sends its adminTest field.
        const submitter = (e.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(e.currentTarget, submitter);
        // The free button: whatever paid plan is ticked, this one is made free (nothing to pay for).
        if (submitter?.getAttribute("value") === "FREE") {
          data.set("plan", "FREE");
          for (const k of ["addons", "creatorCode", "freeStarter", "giftCode", "method"]) data.delete(k);
          setPlan("FREE");
        }
        setTesting(submitter?.getAttribute("name") === "adminTest");
        startTransition(() => action(data));
      }}
    >
      {forUser && <input type="hidden" name="forUser" value={forUser.id} />}
      {assistantOn && <input type="hidden" name="aiTask" value={aiTask} />}
      <div className="new-main">
      {forUser && (
        <p className="notice warn stack-tight">
          <strong>{forUser.banner}</strong>
          <span className="small">{forUser.hint}</span>
        </p>
      )}
      {aiSettings && (
        <>
          <input type="hidden" name="gameMode" value={aiSettings.gameMode} />
          <input type="hidden" name="difficulty" value={aiSettings.difficulty} />
          <input type="hidden" name="pvp" value={aiSettings.pvp ? "on" : "off"} />
          <input type="hidden" name="motd" value={aiSettings.motd} />
          <input type="hidden" name="extraPlugins" value={aiSettings.plugins.join(",")} />
        </>
      )}
      <div hidden={stage!==0} className="wizard-start">
        <h2>{w.choose}</h2>
        <input type="hidden" name="edition" value={edition}/>
        <div className="wizard-games">
          {(["JAVA","TERRARIA", ...OTHER_GAMES] as const).map(ed => (
            <button type="button" key={ed} aria-pressed={edition===ed || (ed==="JAVA" && edition==="BEDROCK")}
              onClick={()=>{setEdition(ed);applyPlayers(step,{edition:ed})}}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/art/covers/${ed.toLowerCase()}.webp`} alt=""/>
              {ed==="JAVA"?"Minecraft":EDITION_NAMES[ed]}
            </button>
          ))}
        </div>
        {(edition==="JAVA" || edition==="BEDROCK") && <>
          <h3>{w.devices}</h3>
          <div className="wizard-devices">
            {[w.pc,w.mobile,w.both].map((label,i)=>(
              <button type="button" key={label} aria-pressed={edition==="BEDROCK"?i===1:crossplay?i===2:i===0}
                onClick={()=>{
                  const ed=i===1?"BEDROCK":"JAVA";
                  const nextGame=i===2 && !canCrossplay({edition:"JAVA",kind:game==="mods"?loader:gameById(game).kind,version:game==="mods"?modVersion:"LATEST"})?"survival":game;
                  setGame(nextGame);setEdition(ed);setCrossplay(i===2);applyPlayers(step,{edition:ed,game:nextGame});
                }}>
                {label}<span className="muted small">{["Java Edition","Bedrock · Windows 10/11","Java + Bedrock"][i]}</span>
              </button>
            ))}
          </div>
          <details><summary>{w.help}</summary>{t.crossplayHint} {w.console}</details>
        </>}
        {freeOk && !ai?.open && !gift && !forUser && <button className="wizard-fast" type="button" onClick={()=>{
          setEdition("JAVA");setGame("survival");setCrossplay(true);setNonPremium(true);setPaperVersion("LATEST");
          setStep(0);setFloor(null);choosePlan("FREE");setAddons([]);setAiRound(x=>x+1);go(3);
        }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="" src="/art/games/survival.svg" width="48" height="58"/>
          <span>{w.fast}<span className="muted small">Minecraft Survival · Java + Bedrock · {format(t.playersFreeBand,{n:freeMax})}</span></span> →
        </button>}
      </div>
      <div hidden={stage!==2}>
      <fieldset className="card new-step stack players-step">
        <legend className="new-step-title">
          {t.playersTitle} <span className="players-now">{PLAYER_STEPS[step].label}</span>
        </legend>
        <input
          type="range"
          className="players-slider"
          min={0}
          max={PLAYER_STEPS.length - 1}
          step={1}
          value={step}
          aria-valuetext={PLAYER_STEPS[step].label}
          onChange={(e) => applyPlayers(Number(e.target.value))}
        />
        <div className="players-ticks" aria-hidden>
          {PLAYER_STEPS.map((s, i) => (
            <button key={s.label} type="button" tabIndex={-1} className={i === step ? "active" : ""} onClick={() => applyPlayers(i)}>
              {s.label}
            </button>
          ))}
        </div>
        {!freeNote && !mods && (
          <div className="players-free-band" style={{ "--free-steps": freeSteps } as CSSProperties}>
            <span>{format(t.playersFreeBand, { n: freeMax })}</span>
          </div>
        )}
        <p className="players-result" aria-live="polite">
          {format(plan === "FREE" ? t.playersFree : t.playersPlan, {
            players: PLAYER_STEPS[step].label,
            plan: planName(plan),
            gb: planById(plan).ramGb,
            n: freeMax,
            price: formatPrice(plans.find((p) => p.id === plan)?.monthly ?? 0, money.currency as Currency, money.locale),
          })}
        </p>
        {freeFits && <p className="players-free-too">{format(t.playersFreeToo, { n: freeMax })}</p>}
        <p className="muted small">{t.playersHint}</p>
      </fieldset>
      </div>
      <div hidden={stage!==3}>
        <h2>{w.review}</h2>
        <div className="card new-names">
          <label>
            {t.name}
            <input
              name="name"
              minLength={3}
              maxLength={32}
              placeholder={t.namePlaceholder}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (!subdomainEdited) setSubdomain(slugify(e.target.value));
              }}
            />
            <span className="muted small">{t.nameOptional}</span>
          </label>
          {edition === "JAVA" && (
            <label>
              {t.subdomain}
              <span className="address-input">
                <input
                  name="subdomain"
                  minLength={3}
                  maxLength={32}
                  value={subdomain}
                  onChange={(e) => {
                    setSubdomainEdited(true);
                    setSubdomain(toAddress(e.target.value));
                    e.target.setCustomValidity("");
                  }}
                  onBlur={() => setSubdomain((a) => a.replace(/-+$/, ""))}
                  // The browser's own "Podaj wartość w wymaganym formacie" doesn't say what's wrong.
                  onInvalid={(e) => e.currentTarget.setCustomValidity(t.errors.invalidSubdomain)}
                />
                <span className="muted">.{domain}</span>
              </span>
              <span className="muted small">{t.subdomainHint}</span>
            </label>
          )}
        </div>
      <section className="card wizard-review">
        {[edition==="JAVA" ? (crossplay && crossplayOffered?"Minecraft Java + Bedrock":"Minecraft Java") : EDITION_NAMES[edition as Edition],
          edition==="JAVA"?t.games[game]:edition==="TERRARIA"?terrariaKind:EDITION_NAMES[edition as Edition],
          planName(plan)+" · "+PLAYER_STEPS[step].label+" "+w.players].map((item,i)=>(
            <div key={i}>{item}<button type="button" className="secondary" onClick={()=>go(i)}>{w.edit}</button></div>
          ))}
        {paying && <div>{t.period}<strong>{format(billing.periodDays,{days:period})}</strong></div>}
        {paying && addonOptions.filter(o=>addons.includes(o.id) && addonFits(o.id, edition)).map(o=>
          <div key={o.id}>+ {o.name}</div>
        )}
        {gifted && <p>{gift?.label}</p>}
        {rewarded && <p>{format(c.useReward,{days:creator.days})}</p>}
        {/* Said here too: the quick start skips the step with the checkbox. */}
        {edition==="JAVA" && nonPremiumOffered && nonPremium && (
          <p className="stack-tight">
            <span>{settings.nonPremium}</span>
            <span className="muted small">{modded ? t.nonPremiumPackHint : t.nonPremiumHint}</span>
          </p>
        )}
        {plan==="FREE" && <p className="muted small">{format(t.playersFree,{gb:planById("FREE").ramGb,n:freeMax,plan:planName(plan)})}</p>}
      </section>
      </div>
      <div className="wizard-mode" hidden={stage!==1}>
      {edition==="BEDROCK" && <p className="card">{t.bedrockHint} · Minecraft Bedrock</p>}
      {edition === "TERRARIA" && (
        <div className="card new-step stack">
          <TerrariaFields
            t={terraria}
            values={v}
            kind={terrariaKind}
            onKind={(k) => {
              setTerrariaKind(k);
              applyPlayers(step, { terrariaKind: k });
            }}
          />
        </div>
      )}
      {edition === "VALHEIM" && (
        <div className="card new-step">
          <ValheimFields t={otherGames} values={v} password={valheimPassword} />
        </div>
      )}
      {edition === "HYTALE" && <p className="notice">{otherGames.hytale.createNote}</p>}
      {edition === "JAVA" && (
        <div className="card new-step stack">
        <fieldset className="stack">
          <legend className="new-step-title">{t.game}</legend>
          <div className="game-tiles">
            {offeredGames(halloween, initialGame).map((g) =>
              // Own mods get a tile per loader, so Fabric, Forge and NeoForge are seen at once.
              g.id === "mods" ? (
                MOD_LOADERS.map((l) => (
                  <label key={l} className="game-tile">
                    <input
                      type="radio"
                      name="game"
                      value="mods"
                      checked={game === "mods" && loader === l}
                      onChange={() => {
                        setGame("mods");
                        setLoader(l);
                        setModVersion(versionFor(versions.loaders, l, modVersion));
                        applyPlayers(step, { game: "mods" });
                      }}
                    />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/art/games/mods.svg" alt="" width={56} height={56} />
                    <strong>{format(t.modsTile, { loader: LOADER_NAMES[l] })}</strong>
                    <span className="muted small game-tile-short">{t.loaderHints[l]}</span>
                    <span className="ram-pill">{format(t.ramFrom, { gb: g.ramGb })}</span>
                  </label>
                ))
              ) : (
              <label key={g.id} className="game-tile">
                <input
                  type="radio"
                  name="game"
                  value={g.id}
                  checked={game === g.id}
                  onChange={() => {
                    setGame(g.id);
                    applyPlayers(step, { game: g.id });
                  }}
                />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/art/games/${g.id === "oneblock" ? "oneblock-grass" : g.id}.svg`} alt="" width={56} height={56} />
                <strong>{t.games[g.id]}</strong>
                <span className="muted small game-tile-short">{gameShort[g.id]}</span>
                <span className="ram-pill">{format(t.ramFrom, { gb: g.ramGb })}</span>
              </label>
              ),
            )}
          </div>
          <GameDetail t={t} game={game} />
          {paperChoices.length > 1 && (
            <label>
              {t.modVersion}
              <select name="version" value={paperChoices.includes(paperVersion) ? paperVersion : "LATEST"} onChange={(e) => setPaperVersion(e.target.value)}>
                {paperChoices.map((ver) => (
                  <option key={ver} value={ver}>
                    {ver === "LATEST" ? (versions.paperLatest ? `${t.latestVersion} (${versions.paperLatest})` : t.latestVersion) : ver}
                  </option>
                ))}
              </select>
              <span className="muted small">{t.paperVersionHint}</span>
            </label>
          )}
        </fieldset>
      {modded && (
        <PackFields
          t={t}
          pack={pack}
          onPack={(slug) => {
            setPack(slug);
            applyPlayers(step, { pack: slug });
          }}
          packIcons={packIcons}
          cfPacks={cfPacks}
          cfPicked={cfPicked}
          curseforge={curseforge}
          planName={planName}
          locale={money.locale}
          initialLink={v.packLink ?? initialPackLink}
        />
      )}
      {mods && (
        <LoaderFields
          t={t}
          loader={loader}
          version={modVersion}
          onLoader={setLoader}
          onVersion={setModVersion}
          versions={versions.loaders}
          latest={versions.modsLatest}
          loaderPicked
        />
      )}
      {edition === "JAVA" && nonPremiumOffered && (
        <label className="check">
          <input type="checkbox" name="nonPremium" checked={nonPremium} onChange={(e) => setNonPremium(e.target.checked)} />
          <span className="stack-tight">
            <span>{settings.nonPremium}</span>
            <span className="muted small">{modded ? t.nonPremiumPackHint : t.nonPremiumHint}</span>
          </span>
        </label>
      )}
      {crossplayOffered && (
        <label className="check">
          <input type="checkbox" name="crossplay" checked={crossplay} onChange={(e) => setCrossplay(e.target.checked)} />
          <span className="stack-tight">
            <span>{settings.crossplay}</span>
            <span className="muted small">{t.crossplayHint} {mods && settings.crossplayMods}</span>
          </span>
        </label>
      )}
        </div>
      )}
      </div>
      </div>
      <aside className="wizard-side">
      <div className="wizard-plans stack" hidden={stage!==2}>
      {freeOk && plan!=="FREE" && !gifted && <button type="button" className="secondary" onClick={()=>choosePlan("FREE")}>{w.free}</button>}
      {/* The free plan has no tile: with none of the paid ones ticked, the form sends this. */}
      {plan === "FREE" && <input type="hidden" name="plan" value="FREE" />}
      {plan === "FREE" && freeOk && (
        <p className="free-picked">
          <strong>{t.freePicked}</strong>
          <span className="muted small">{format(t.freePickedHint, { gb: planById("FREE").ramGb, n: freeMax })}</span>
        </p>
      )}
      {!freeOk && freeNote && <p className="muted small">{format(t.freeUnavailable, { why: freeNote })}</p>}
      <PlanPicker
        // Remounted when a mod pack rules out smaller plans, so it picks up the new default.
        key={`${minPlan}-${aiRound}`}
        plans={choices}
        defaultPlan={plan}
        plan={plan}
        periodLabels={{ days: billing.periodDays, off: billing.periodOff }}
        labels={{ plan: plan === "FREE" ? t.paidPlans : t.plan, period: t.period, total: billing.total, perDay: t.perDay }}
        formatMoney={money}
        onPlanChange={choosePlan}
        defaultDays={period}
        onDaysChange={setPeriod}
        onTotalChange={setTotal}
        sale={gifted ? undefined : sale ?? (paying && promoTyped && creator.promo?.code === CHRISTMAS_CODE
          ? { percent: creator.promo.discount, note: format(creator.promo.hint, { percent: creator.promo.discount }) }
          : undefined)}
        // A gift pays for the plan alone; add-ons can be bought later in the panel.
        addons={gifted ? undefined : {
          // The own domain is for Java addresses only, console joining for Minecraft.
          options: addonOptions.filter((o) => addonFits(o.id, edition)),
          initial: addons.filter((a) => addonFits(a, edition)),
          labels: { title: paidAddons.pickTitle, hint: paidAddons.pickHint, price: paidAddons.price },
          domainCheck: paidAddons.domainCheck,
          onChange: setAddons,
        }}
      />
      {ramLow && (
        <p className="notice warn">
          {format(t.ramLow, { game: t.games[game], gb: wanted, plan: planById(plan).ramGb })}
        </p>
      )}
      {(edition === "JAVA" || edition === "BEDROCK") && (
        <p className="muted small">
          {t.ramHelp}{" "}
          <Link href="/#ram" target="_blank">
            {t.ramHelpLink}
          </Link>
        </p>
      )}
      {gift && giftPlan && (
        <label className="check creator-reward">
          <input type="checkbox" name="giftCode" value={gift.code} checked={useGift} onChange={(e) => setUseGift(e.target.checked)} />
          <span className="stack-tight">
            <span>{gift.label}</span>
            <span className="muted small">{gift.hint}</span>
          </span>
        </label>
      )}
      {!gifted && plan === "STARTER" && creator.freeStarters > 0 && (
        <label className="check creator-reward">
          <input type="checkbox" name="freeStarter" checked={freeStarter} onChange={(e) => setFreeStarter(e.target.checked)} />
          <span className="stack-tight">
            <span>{format(c.useReward, { days: creator.days })}</span>
            <span className="muted small">{format(c.useRewardHint, { n: creator.freeStarters })}</span>
          </span>
        </label>
      )}
      </div>
      <div className="stack" hidden={stage!==3}>
      {paying && (
        <label>
          {creator.promo?.label ?? c.codeField}
          <input
            name="creatorCode"
            value={creatorCode}
            onChange={(e) => setCreatorCode(e.target.value)}
            maxLength={20}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={c.codePlaceholder}
          />
          {!(promoTyped && creator.promo?.code === CHRISTMAS_CODE) && (
            <span className="muted small">
              {promoTyped
                ? format(creator.promo!.hint, { percent: creator.promo!.discount })
                : format(creatorCode.trim() ? c.codeApplied : c.codeFieldHint, { percent: creator.discount })}
            </span>
          )}
        </label>
      )}
      {paying && (
        <>
          <p className="muted small">{cashbill ? billing.methodsSplit : billing.methods}</p>
          <PaymentConsent legal={legal} />
        </>
      )}
      {ai?.open && aiTask && assistantFits && (
        <label className="check ai-with-assistant">
          <input type="checkbox" name="withAssistant" checked={withAssistant} onChange={(e) => setWithAssistant(e.target.checked)} />
          <span className="stack-tight">
            <span>
              <Sparkles size={16} aria-hidden /> {format(ai.t.withAssistant, assistant!)}
            </span>
            <span className="muted small">{plan === "FREE" ? ai.t.withAssistantFree : format(ai.t.withAssistantHint, assistant!)}</span>
          </span>
        </label>
      )}
      {/* A free server's assistant is bought on its own page, with the levels there. */}
      {assistantOn && paying && (
        <div className="stack-tight ai-levels" role="radiogroup" aria-label={ai!.t.withAssistantLevel}>
          {ai!.assistant.levels.map((l) => (
            <label key={l.id} className="choice plan-choice">
              <input type="radio" name="assistantLevel" value={l.id} checked={l.id === levelId} onChange={() => setLevelId(l.id)} />
              <span className="stack-tight">
                <strong>
                  {l.name} · +{l.price}
                </strong>
                <span className="muted small">{l.for}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      {/* Pinned to the bottom of the side card (on phones, of the screen) so it's always in sight. */}
      <div className="new-submit">
        {state.error && <p className="error">{t.errors[state.error]}</p>}
        {plan === "FREE" && assistantOn && <p className="notice">{format(ai!.t.payPlus, { price: assistant!.price })}</p>}
        {plan === "FREE" ? (
          <button type="submit" name="plan" value="FREE" formNoValidate disabled={pending} className="free-button">
            {pending && !testing ? t.creating : forUser ? forUser.submit : t.createFree}
            {!pending && <span className="new-submit-total">{formatPrice(0, money.currency as Currency, money.locale)}</span>}
          </button>
        ) : (
        <button type="submit" {...(paying && cashbill && { name: "method", value: "card" })} disabled={pending} className={paying ? "pay-button" : undefined}>
          <span className="pay-label">
            {pending && !testing ? (paying ? billing.redirecting : t.creating) : paying ? t.createAndPay : forUser ? forUser.submit : t.create}
            {paying && total && !pending && (
              <span className="new-submit-total">
                {total}
                {assistantOn && ` ${format(ai!.t.payPlus, { price: assistant!.price })}`}
              </span>
            )}
          </span>
          {paying && <PayBadges method={cashbill ? "cards" : "main"} />}
        </button>
        )}
        {/* Every way to pay stays in sight together. */}
        {paying && cashbill && <CashbillButton t={billing} disabled={pending} />}
      </div>
      {admin && !forUser && (
        <>
          <button type="submit" className="secondary" name="adminTest" value="on" disabled={pending}>
            {pending && testing ? t.creating : t.adminTest}
          </button>
          <p className="muted small">{t.adminTestHint}</p>
        </>
      )}
      </div>
      </aside>
      {(mods || modded || tmod || wanted>planById("FREE").ramGb) && stage<3 && plan!=="FREE" &&
        <p className="notice" role="status">{modded || tmod?w.required:w.recommend} <strong>{planName(plan)}</strong> · {planById(plan).ramGb} GB RAM. {crossplay && (mods || modded) && !crossplayOffered && w.javaOnly}</p>}
      <div className="wizard-actions">
        {stage>0 && <button type="button" className="secondary" onClick={()=>go(stage-1)}>← {w.back}</button>}
        {stage<3 && <span aria-live="polite">{planName(plan)}<strong>{paying ? total : formatPrice(0,money.currency as Currency,money.locale)}</strong>
          {paying && <small>{format(billing.periodDays,{days:period})}</small>}
        </span>}
        {stage<3 && <button type="button" onClick={e=>{
          const invalid=e.currentTarget.form?.querySelector<HTMLInputElement>(stage===1?".wizard-mode input:invalid":".wizard-plans input:invalid");
          if(stage>0 && invalid && invalid.getClientRects().length){invalid.reportValidity();return;}
          go(stage+1)
        }}>{stage===2?w.review:w.next} →</button>}
      </div>
    </form>
    </>
  );
}

/** The picked ready game in words, under its tile: what it is and the plugins it starts with. */
function GameDetail({ t, game }: { t: Messages["server"]; game: GameId }) {
  const extras = gamePluginTitles(game);
  return (
    <div className="game-detail" aria-live="polite">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/art/games/${game === "oneblock" ? "oneblock-grass" : game}.svg`} alt="" width={40} height={40} />
      <span className="stack-tight">
        <strong>{t.games[game]}</strong>
        <span className="muted small">{t.gameHints[game]}</span>
        {extras.length > 0 && <span className="small">{format(t.withPlugins, { list: extras.join(", ") })}</span>}
      </span>
    </div>
  );
}

/** A Valheim server's password (Valheim needs one) and its difficulty preset. */
function ValheimFields({ t, values, password }: { t: Messages["otherGames"]; values: Record<string, string>; password: string }) {
  return (
    <div className="option-row">
      <label>
        {t.valheim.password}
        <input
          name="password"
          required
          minLength={5}
          maxLength={VALHEIM_PASSWORD_MAX}
          pattern="[A-Za-z0-9]{5,20}"
          defaultValue={values.password || password}
          autoComplete="off"
          spellCheck={false}
        />
        <span className="muted small">{t.valheim.passwordHint}</span>
      </label>
      <label>
        {t.valheim.preset}
        <select name="valheimPreset" defaultValue={values.valheimPreset ?? "normal"}>
          {VALHEIM_PRESETS.map((p) => (
            <option key={p} value={p}>
              {t.valheim.presets[p]}
            </option>
          ))}
        </select>
        <span className="muted small">{t.valheim.presetHint}</span>
      </label>
    </div>
  );
}

/** A Terraria server's type and the world it makes on its first start. */
function TerrariaFields({
  t,
  values,
  kind,
  onKind,
}: {
  t: Messages["terraria"];
  values: Record<string, string>;
  kind: TerrariaKind;
  onKind: (k: TerrariaKind) => void;
}) {
  return (
    <>
      <fieldset className="stack">
        <legend>{t.kind}</legend>
        <div className="plan-options">
          {TERRARIA_KINDS.map((k) => (
            <label key={k} className="choice plan-choice">
              <input type="radio" name="terrariaKind" value={k} checked={kind === k} onChange={() => onKind(k)} />
              <span className="stack-tight">
                <strong>{t.kinds[k]}</strong>
                <span className="muted small">{t.kindHints[k]}</span>
                {k === "tmodloader" && <span className="ram-pill">{t.tmodPlan}</span>}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="option-row">
        <label>
          {t.size}
          <select name="worldSize" defaultValue={values.worldSize ?? "medium"}>
            {WORLD_SIZES.map((s) => (
              <option key={s} value={s}>
                {t.sizes[s]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.difficulty}
          <select name="worldDifficulty" defaultValue={values.worldDifficulty ?? "classic"}>
            {WORLD_DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {t.difficulties[d]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        {t.seed}
        <input name="seed" maxLength={32} defaultValue={values.seed ?? ""} spellCheck={false} />
        <span className="muted small">{t.seedHint}</span>
      </label>
      <label>
        {t.password}
        <input name="password" maxLength={SERVER_PASSWORD_MAX} defaultValue={values.password ?? ""} autoComplete="off" spellCheck={false} />
        <span className="muted small">{t.passwordHint}</span>
      </label>
    </>
  );
}
