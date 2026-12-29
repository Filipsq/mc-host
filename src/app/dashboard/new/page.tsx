import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { db } from "@/lib/db";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { addonOptions, planOptions } from "@/lib/planOptions";
import { getPackArt } from "@/lib/modrinth";
import { curseforgeEnabled, curseforgePackOptions, resolveCurseforgePack } from "@/lib/curseforge";
import { curseforgePackValue } from "./ModFields";
import { CURATED_PACKS, isModLoader, planForRam } from "@/lib/modpacks";
import { OTHER_GAME_MIN_PLAN, newValheimPassword } from "@/lib/otherGames";
import { isGameId } from "@/lib/games";
import { DESCRIPTION_MAX, aiDailyLimit, aiEnabled } from "@/lib/ai";
import { ASSISTANT_DAYS, ASSISTANT_LEVELS } from "@/lib/assistant";
import { formatPrice } from "@/lib/plans";
import { planFromLink } from "@/lib/startPack";
import { isAdmin } from "@/lib/admin";
import { CREATOR_DISCOUNT, FREE_STARTER_DAYS, suggestedCreatorCode } from "@/lib/creator";
import { usableGift } from "@/lib/gifts";
import { HALLOWEEN_CODE, HALLOWEEN_DISCOUNT, halloweenOn } from "@/lib/halloween";
import { CHRISTMAS_CODE, CHRISTMAS_DISCOUNT, christmasOn } from "@/lib/christmas";
import { BLACK_FRIDAY_DISCOUNT, blackFridayOn } from "@/lib/blackFriday";
import CreateServerForm from "./CreateServerForm";
import { allLoaderVersions, latestVersionNumber, offeredVersions } from "@/lib/addonVersions";
import { GAMES } from "@/lib/games";
import { versionsFor } from "@/lib/settings";
import { paysafecardEnabled } from "@/lib/cashbill";

// What a pack from a Modrinth link is guessed to need (Modrinth doesn't say): most big packs run on Standard.
const MR_PACK_RAM_GB = 6;

type Props = { searchParams: Promise<{ pack?: string; cf?: string; mr?: string; game?: string; opis?: string; ai?: string; prezent?: string; kod?: string; dla?: string; plan?: string }> };

export default async function NewServerPage({ searchParams }: Props) {
  const session = await getSession();
  if (!session?.user?.id) {
    // A description from the home page's AI box survives signing in.
    const { opis } = await searchParams;
    redirect(opis ? `/login?opis=${encodeURIComponent(opis.slice(0, DESCRIPTION_MAX))}` : "/login");
  }
  const [t, { locale, currency }, ownFreeCount, packArt, { pack, cf, mr, game, opis, ai, prezent, kod, dla, plan }, admin, code, { freeStarters }] = await Promise.all([
    getMessages(),
    getPreferences(),
    // An admin's test servers don't use up their own free one.
    db.server.count({ where: { ownerId: session.user.id, plan: "FREE", adminTest: false } }),
    getPackArt(CURATED_PACKS.map((p) => p.slug)),
    searchParams,
    isAdmin(session.user.id),
    suggestedCreatorCode(session.user.id),
    db.user.findUniqueOrThrow({ where: { id: session.user.id }, select: { freeStarters: true } }),
  ]);
  // An admin making a server on a customer's account (admin user page): any plan, nothing to pay.
  const forUser = admin && dla ? await db.user.findUnique({ where: { id: dla }, select: { id: true, email: true } }) : null;
  const freeCount = forUser ? 0 : ownFreeCount;
  const hasFree = freeCount > 0;
  // Came from "Załóż nowy serwer z prezentem": the gift's plan, paid with its code.
  const giftFound = prezent && !forUser ? await usableGift(prezent) : null;
  const gift = giftFound && "gift" in giftFound ? giftFound.gift : null;
  // A paid plan picked in the price list on the home page (src/app/graj); the free one is what the form starts on anyway.
  const linked = gift || forUser ? undefined : planFromLink(plan);
  const chosenPlan = linked === "FREE" ? undefined : linked;
  const plans = planOptions(t, currency).map((p) =>
    p.id === "FREE" && hasFree ? { ...p, disabledNote: t.server.freeTaken } : p,
  );

  // Coming from a pack on the home page (or a game in the empty panel): that pack
  // or game, a pack on the smallest plan it runs on.
  const chosen = CURATED_PACKS.find((p) => p.slug === pack);
  const found = cf && curseforgeEnabled() ? await resolveCurseforgePack({ slug: cf }) : null;
  const cfPack = found && typeof found === "object" ? found : undefined;
  const cfPacks = curseforgeEnabled() ? await curseforgePackOptions(cfPack) : [];
  // A Modrinth pack outside the curated ones (the Halloween band's horror pack): picked as "another pack".
  const mrPack = !chosen && !cfPack && mr && /^[A-Za-z0-9_-]{2,64}$/.test(mr) ? mr : undefined;
  const initialGame = chosen || cfPack || mrPack ? "modpack" : isGameId(game) ? game : undefined;
  const defaultPlan = gift
    ? gift.plan
    : chosenPlan
      ? chosenPlan
    : game === "valheim" || game === "hytale"
      ? OTHER_GAME_MIN_PLAN[game === "valheim" ? "VALHEIM" : "HYTALE"]
    : initialGame === "modpack"
      ? planForRam(cfPack?.ramGb ?? (mrPack ? MR_PACK_RAM_GB : (chosen ?? CURATED_PACKS[0]).ramGb))
      : !forUser && (hasFree || freeStarters > 0)
        ? "STARTER"
        : "FREE";
  // Versions each Paper game and each mod loader offers, with the numbers behind "Najnowsza".
  const paperKinds = [...new Set(GAMES.map((g) => g.kind))].filter((k) => !isModLoader(k) && versionsFor(k).length > 0);
  const [paperLists, loaderVersions, paperLatest, modsLatest] = await Promise.all([
    Promise.all(paperKinds.map(offeredVersions)),
    allLoaderVersions(),
    latestVersionNumber("vanilla"),
    latestVersionNumber("fabric"),
  ]);
  const versions = {
    paper: Object.fromEntries(paperKinds.map((k, i) => [k, paperLists[i]])),
    loaders: loaderVersions,
    paperLatest,
    modsLatest,
  };
  const packIcons = Object.fromEntries(CURATED_PACKS.map((p) => [p.slug, packArt.get(p.slug)?.icon]));

  return (
    <main className="new-page stack">
      <Link className="back" href={forUser ? `/admin/users/${forUser.id}` : "/dashboard"}>{t.server.back}</Link>
      <CreateServerForm
        cashbill={paysafecardEnabled(currency)}
        title={t.server.newTitle}
        t={t.server}
        paidAddons={t.paidAddons}
        addonOptions={addonOptions(t, currency)}
        terraria={t.terraria}
        gameShort={t.home.gameShort}
        otherGames={t.otherGames}
        valheimPassword={newValheimPassword()}
        initialEdition={game === "terraria" ? "TERRARIA" : game === "valheim" ? "VALHEIM" : game === "hytale" ? "HYTALE" : undefined}
        settings={t.settings}
        versions={versions}
        billing={t.billing}
        legal={t.legal}
        plans={plans}
        defaultPlan={defaultPlan}
        chosenPlan={chosenPlan}
        initialGame={initialGame}
        halloween={halloweenOn()}
        sale={blackFridayOn() && !forUser ? { percent: BLACK_FRIDAY_DISCOUNT, note: format(t.blackFriday.note, { percent: BLACK_FRIDAY_DISCOUNT }) } : undefined}
        initialPack={cfPack ? curseforgePackValue(cfPack.slug) : mrPack ? "custom" : chosen?.slug}
        initialPackLink={mrPack && `https://modrinth.com/modpack/${mrPack}`}
        cfPacks={cfPacks}
        cfPicked={!!cfPack}
        curseforge={curseforgeEnabled()}
        packIcons={packIcons}
        domain={process.env.GAME_DOMAIN ?? "localhost"}
        money={{ locale, currency }}
        admin={admin}
        forUser={
          forUser
            ? {
                id: forUser.id,
                banner: format(t.admin.createFor.banner, { email: forUser.email }),
                hint: t.admin.createFor.bannerHint,
                submit: t.admin.createFor.submit,
              }
            : undefined
        }
        creator={{
          t: t.creator,
          // A code from a link (the Halloween band on the home page) before the inviter's.
          code: kod?.trim().slice(0, 20) || code,
          freeStarters: forUser ? 0 : freeStarters,
          discount: CREATOR_DISCOUNT,
          days: FREE_STARTER_DAYS,
          promo: christmasOn()
            ? { code: CHRISTMAS_CODE, discount: CHRISTMAS_DISCOUNT, hint: t.christmas.applied, label: t.christmas.label }
            : halloweenOn() ? { code: HALLOWEEN_CODE, discount: HALLOWEEN_DISCOUNT, hint: t.halloween.codeApplied, label: t.halloween.codeField } : undefined,
        }}
        gift={
          gift
            ? {
                code: gift.code,
                plan: gift.plan,
                label: format(t.gifts.useGift, { plan: t.plans[gift.plan], days: gift.days }),
                hint: format(t.gifts.useGiftHint, { code: gift.code }),
              }
            : undefined
        }
        ai={
          aiEnabled()
            ? {
                t: t.ai,
                settings: t.settings,
                limits: { daily: aiDailyLimit(), length: DESCRIPTION_MAX },
                initialPrompt: opis?.trim().slice(0, DESCRIPTION_MAX) || undefined,
                // "Utwórz z AI" (home page button, or the link above the form): the creator with the paid assistant.
                open: !forUser && (ai === "1" || !!opis?.trim()),
                assistant: {
                  days: ASSISTANT_DAYS,
                  levels: ASSISTANT_LEVELS.map((l) => ({ id: l.id, price: formatPrice(l.price[currency], currency, locale), ...t.assistant.levels[l.id] })),
                },
              }
            : undefined
        }
      />
    </main>
  );
}
