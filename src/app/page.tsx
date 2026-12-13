import Link from "next/link";
import type { CSSProperties } from "react";
import type { Plan } from "@prisma/client";
import { Check, CreditCard, Flame, Gift, Sparkles } from "lucide-react";
import { cookies } from "next/headers";
import { auth } from "@/auth";
import { getMessages, getPreferences } from "@/i18n/server";
import { format } from "@/i18n/messages";
import { dayPrice, formatPrice, planById, plans } from "@/lib/plans";
import { periodPrice } from "@/lib/periods";
import { gamePluginTitles, offeredGames } from "@/lib/games";
import { CURATED_PACKS } from "@/lib/modpacks";
import { KNOWN_PLUGINS, PLUGIN_SETS } from "@/lib/plugins";
import RamCalculator from "@/components/RamCalculator";
import PackGallery from "@/components/PackGallery";
import ReviewMarquee from "@/components/ReviewMarquee";
import { Archive, Cpu, MapPin, RotateCcw, Star } from "lucide-react";
import { homeReviews } from "@/lib/reviews";
import { BRAND_NAME } from "@/lib/brand";
import CurseforgeTop from "@/components/CurseforgeTop";
import Clouds from "@/components/Clouds";
import PauseOffscreen from "@/components/PauseOffscreen";
import EditionIcon from "@/components/EditionIcon";
import HalloweenGames from "@/components/HalloweenGames";
import { FeatureArt, GameArt, PanelDemo, StepArt } from "@/components/HomeArt";
import ShowMore from "@/components/ShowMore";
import HeroStage, { HeroGround } from "@/components/HeroStage";
import StickyCta from "@/components/StickyCta";
import { getPackArt } from "@/lib/modrinth";
import { topCurseforgePacks } from "@/lib/curseforge";
import { DESCRIPTION_MAX, aiEnabled } from "@/lib/ai";
import { halloweenOn } from "@/lib/halloween";
import { BLACK_FRIDAY_DISCOUNT, blackFridayOn, salePrice } from "@/lib/blackFriday";
import HalloweenBand from "@/components/HalloweenBand";
import ChristmasGame from "@/components/ChristmasGame";
import { christmasOn } from "@/lib/christmas";
import { HuntPumpkin } from "@/components/Halloween";
import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import { guides } from "@/lib/guides";
import { REFERRAL_COOKIE, REFERRAL_DAYS, REFERRAL_MIN_DAYS } from "@/lib/referrals";

// One address for the home page, so Google doesn't split it between "/" and "/?ref=...".
export const metadata: Metadata = { alternates: { canonical: "/" } };

// How far a hero layer drifts with the mouse, in px (see HeroStage).
const depth = (dx: number, dy: number) => ({ "--dx": dx, "--dy": dy }) as CSSProperties;

// The order of the feature cards; each card has its own picture, so no extra icon.
const featureKeys = ["free", "editions", "sleep", "address", "console", "payments"] as const;


export default async function Home() {
  const [{ locale, currency }, t, session, packArt, cfPacks, jar, reviews] = await Promise.all([
    getPreferences(),
    getMessages(),
    auth(),
    getPackArt(CURATED_PACKS.map((p) => p.slug)),
    topCurseforgePacks(),
    cookies(),
    homeReviews().catch(() => null),
  ]);
  // Came through a friend's invite link (/r/<code>) and hasn't signed up yet.
  const invited = !session?.user && jar.has(REFERRAL_COOKIE);
  const domain = process.env.GAME_DOMAIN ?? "localhost";
  const start = session?.user ? "/dashboard/new" : "/signup";
  const free = planById("FREE");
  const h = t.home;
  // The headline's second half ("który budzi się, gdy wchodzisz") is set in green.
  const comma = h.title.indexOf(", ");
  const titleHead = comma > 0 ? h.title.slice(0, comma) : h.title;
  const titleTail = comma > 0 ? h.title.slice(comma + 2) : "";
  // The pumpkin hunt (lib/halloween.ts): one pumpkin hidden in each of these spots.
  const halloween = halloweenOn();
  const sale = blackFridayOn();
  const christmas = christmasOn();
  const faq = h.faq.map((item) => ({
    q: item.q,
    a: format(item.a, { domain, gb: free.ramGb, n: free.maxPlayers ?? 0, days: REFERRAL_DAYS, min: REFERRAL_MIN_DAYS }),
  }));
  const pumpkin = (id: string) => halloween && <HuntPumpkin id={id} label={t.halloween.pumpkin} className={`hunt-${id}`} />;

  return (
    <main className="home">
      <PauseOffscreen />
      <StickyCta href={start} label={h.cta} />
      <section className={christmas ? "hero winter-hero" : "hero"}>
        <Clouds />
        {christmas && <div className="winter-snow" aria-hidden />}
        <div className="container hero-grid">
          <div className="hero-copy">
            {invited && (
              <p className="notice success invite-banner">
                <Gift size={18} aria-hidden />
                <span>{format(t.referrals.homeBanner, { days: REFERRAL_DAYS, min: REFERRAL_MIN_DAYS })}</span>
                <Link className="button small" href="/signup">{t.referrals.homeBannerButton}</Link>
              </p>
            )}
            <p className="eyebrow rise">{h.eyebrow}</p>
            <h1 className="display rise">{titleHead}{titleTail && <>, <span className="title-tail">{titleTail}</span></>}</h1>
            <p className="lead rise">{h.subtitle}</p>
            {aiEnabled() && (
              // Signed out, this goes through sign-up first; the description comes along.
              <form className="ai-hero" action={session?.user ? "/dashboard/new" : "/signup"} method="get">
                <label className="ai-hero-label" htmlFor="ai-hero-input">
                  <span className="ai-badge">{t.ai.badge}</span> {t.ai.heroTitle}
                </label>
                <div className="ai-hero-bar">
                  <Sparkles className="ai-hero-icon" size={20} aria-hidden />
                  <input id="ai-hero-input" name="opis" required maxLength={DESCRIPTION_MAX} placeholder={t.ai.heroPlaceholder} autoComplete="off" />
                  <button type="submit">{t.ai.heroButton}</button>
                </div>
                <p className="ai-hero-try muted small">
                  <span>{t.ai.heroTry}</span>
                  {t.ai.examples.slice(0, 3).map((ex) => (
                    <Link key={ex} className="chip" href={`${session?.user ? "/dashboard/new" : "/signup"}?opis=${encodeURIComponent(ex)}`}>{ex}</Link>
                  ))}
                </p>
                <p className="muted small">{t.ai.heroHint}</p>
              </form>
            )}
            <div className="hero-actions rise">
              <Link className="button large" href={start}>{h.cta}</Link>
              <Link className="button large secondary" href="#cennik">{h.ctaSecondary}</Link>
            </div>
            <ul className="perks rise">
              {[h.perkNoCard, h.perkBlik, h.perkAddress].map((perk) => (
                <li key={perk}><Check size={16} aria-hidden /> {perk}</li>
              ))}
            </ul>
            {christmas && <ChristmasGame t={t.christmas} signedIn={!!session?.user} />}
          </div>
          <HeroStage>
            {/* A small diorama: the island behind and the
                real flow (pick a game, it installs, the address is online) in front. */}
            <div className="hero-island depth" style={depth(-14, -5)} aria-hidden>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/art/island.svg" alt="" width={560} height={520} />
            </div>
            {pumpkin("hero")}
            <div className="hero-panel depth" style={depth(6, 3)}>
              <PanelDemo
                demo={h.demo}
                games={[t.server.games.survival, t.server.games.lifesteal, t.server.games.mods]}
                freePlan={t.plans.FREE}
                online={t.server.live.online}
                domain={domain}
              />
            </div>
          </HeroStage>
        </div>
        <HeroGround />
      </section>

      {halloween && (
        <HalloweenBand t={t.halloween} signedIn={!!session?.user}>
          <HalloweenGames />
        </HalloweenBand>
      )}

      {reviews && (
        <section className="section reviews-band" id="opinie">
          <div className="container stack">
            <header className="reviews-head">
              <h2>{h.reviewsTitle}</h2>
              <p className="review-average">
                <span className="review-stars" aria-hidden>
                  {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={18} className={n <= Math.round(reviews.average) ? "on" : undefined} />)}
                </span>
                <strong>{format(h.reviewsAverage, { avg: reviews.average.toLocaleString(locale), n: reviews.count })}</strong>
              </p>
            </header>
            <ReviewMarquee items={reviews.items} starsAria={t.reviews.starsAria} replyFrom={format(t.reviews.replyFrom, { brand: BRAND_NAME })} label={h.reviewsTitle} />
            <p className="muted small center">{h.reviewsNote}</p>
          </div>
        </section>
      )}

      <section className="section hunt-spot" id="paczki">
        <div className="container stack-large">
          <header className="section-head">
            <h2 className="display">{h.galleryTitle}</h2>
            <p className="muted">{h.gallerySubtitle}</p>
          </header>
          <PackGallery t={t.server} cta={h.galleryCta} planNames={t.plans} art={packArt} cf={cfPacks} />
          <p className="muted small center">{h.galleryMore}</p>
        </div>
      </section>

      <section className="section hunt-spot">
        {pumpkin("features")}
        <div className="container">
          <header className="section-head">
            <h2 className="display">{h.featuresTitle}</h2>
            <p className="muted">{h.featuresSubtitle}</p>
          </header>
          <ul className="feature-grid">
            {featureKeys.map((key) => {
              return (
                <li key={key} className={`feature feature-${key}`}>
                  <FeatureArt kind={key} art={h.art} domain={domain} online={t.server.live.online} zero={formatPrice(0, currency, locale)} />
                  <h3>{h.features[key].title}</h3>
                  <p className="muted">{format(h.features[key].text, { domain })}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="section alt" id="jak-to-dziala">
        <div className="container">
          <header className="section-head">
            <h2 className="display">{h.stepsTitle}</h2>
          </header>
          <ol className="steps">
            {h.steps.map((step, i) => (
              <li key={step.title} className="step">
                <StepArt step={i} art={h.art} signUp={t.nav.signUp} domain={domain} />
                <span className="step-number">{i + 1}</span>
                <h3>{step.title}</h3>
                <p className="muted">{step.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="section hunt-spot" id="gry">
        {pumpkin("games")}
        <div className="container stack-large">
          <header className="section-head">
            <h2 className="display">{h.gamesTitle}</h2>
            <p className="muted">{h.gamesSubtitle}</p>
          </header>
          <ul className="game-grid">
            {offeredGames(halloween).map((g) => {
              const extras = gamePluginTitles(g.id);
              return (
                <li key={g.id} className="feature game-card">
                  <GameArt id={g.id} />
                  <h3>{t.server.games[g.id]}</h3>
                  <p className="muted">{h.gameShort[g.id]}</p>
                  {extras.length > 0 && (
                    <ul className="plugin-chips" aria-label={t.server.withPlugins.split(":")[0]}>
                      {extras.map((name) => <li key={name}>{name}</li>)}
                    </ul>
                  )}
                  <span className="ram-pill">{format(t.server.ramFrom, { gb: g.ramGb })}</span>
                </li>
              );
            })}
          </ul>

          <ShowMore show={h.moreShow} hide={h.moreHide}>
            {cfPacks && cfPacks.length > 0 && (
              <div className="stack" id="curseforge">
                <h3 className="subsection-title"><Flame size={20} aria-hidden /> {h.cfTitle}</h3>
                <p className="muted">{h.cfSubtitle}</p>
                <CurseforgeTop
                  packs={cfPacks}
                  t={h}
                  server={t.server}
                  planNames={t.plans}
                  locale={locale}
                  link={(slug) => `/graj?cf=${slug}`}
                />
                <p className="muted small">
                  <a href="https://www.curseforge.com/minecraft/search?class=modpacks" target="_blank" rel="noreferrer">
                    {h.cfSource}
                  </a>
                </p>
              </div>
            )}

            <div className="stack">
              <h3 className="subsection-title">{h.setsTitle}</h3>
              <p className="muted">{h.setsSubtitle}</p>
              <ul className="pack-grid">
                {PLUGIN_SETS.map((set) => (
                  <li key={set.id} className="pack-card">
                    <strong>{t.plugins.setNames[set.id]}</strong>
                    <span className="muted small">{t.plugins.setHints[set.id]}</span>
                    <span className="small">{set.plugins.map((p) => KNOWN_PLUGINS[p].title).join(" · ")}</span>
                  </li>
                ))}
              </ul>
            </div>
          </ShowMore>

          {/* The other games side by side, one card each, all with the same button. */}
          <div className="more-games">
            <h3>{h.moreGamesTitle}</h3>
            <ul>
              {([
                { ed: "TERRARIA", id: "terraria", title: h.terrariaTitle, text: h.terrariaText, cta: h.terrariaCta },
                { ed: "VALHEIM", id: "valheim", ...h.otherGames.valheim },
                { ed: "HYTALE", id: "hytale", ...h.otherGames.hytale },
              ] as const).map((g) => (
                <li key={g.id} id={g.id} className="more-game">
                  <span className="more-game-icon"><EditionIcon edition={g.ed} size={32} /></span>
                  <h4>{g.title}</h4>
                  <p className="muted">{g.text}</p>
                  <Link className="button secondary" href={session?.user ? `/dashboard/new?game=${g.id}` : "/signup"}>
                    {g.cta}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="section alt hunt-spot" id="cennik">
        {pumpkin("pricing")}
        <div className="container">
          <header className="section-head">
            <h2 className="display">{h.pricingTitle}</h2>
            <p className="muted">{h.pricingSubtitle}</p>
          </header>
          {/* Said once here instead of on every card, so the cards only show what differs. */}
          <p className="plans-common">
            <span>{h.allPlans}</span>
            <span><Check size={16} aria-hidden /> {t.plans.support}</span>
            <span><Check size={16} aria-hidden /> {t.plans.ddos}</span>
          </p>
          {sale && <p className="notice sale-note plans-sale">{format(t.blackFriday.pricing, { percent: BLACK_FRIDAY_DISCOUNT })}</p>}
          <ul className="plans">
            {plans.map((p) => {
              const recommended = p.id === "STANDARD";
              // While the Black Friday sale lasts, what checkout takes (blackFriday.ts).
              const monthly = p.price[currency];
              const price = sale ? salePrice(monthly) : monthly;
              return (
                <li key={p.id} className={`plan${recommended ? " recommended" : ""}`}>
                  {recommended && <span className="ribbon">{h.recommended}</span>}
                  <h3>{t.plans[p.id]}</h3>
                  {sale && monthly > 0 && (
                    <p className="price-was">
                      <s>{formatPrice(monthly, currency, locale)}</s> <span className="sale-badge">-{BLACK_FRIDAY_DISCOUNT}%</span>
                    </p>
                  )}
                  <p className="price">
                    {formatPrice(price, currency, locale)} <span>{h.perMonth}</span>
                  </p>
                  {monthly > 0 && (
                    <p className="price-day">{format(h.perDay, { price: formatPrice(dayPrice(price), currency, locale) })}</p>
                  )}
                  <p className="price-note">
                    {monthly > 0
                      ? format(h.longerPeriod, { price: formatPrice(sale ? salePrice(periodPrice(monthly, 90)) : periodPrice(monthly, 90), currency, locale) })
                      : h.freeForever}
                  </p>
                  <ul className="features">
                    <li><Check size={16} aria-hidden /> {format(t.plans.ram, { gb: p.ramGb })}</li>
                    <li><Check size={16} aria-hidden /> {format(t.plans.disk, { gb: p.diskGb })}</li>
                    <li>
                      <Check size={16} aria-hidden />{" "}
                      {p.maxPlayers === null ? t.plans.unlimitedPlayers : format(t.plans.players, { n: p.maxPlayers })}
                    </li>
                    <li><Check size={16} aria-hidden /> {p.alwaysOn ? t.plans.alwaysOn : t.plans.sleeps}</li>
                    <li className={p.backupsKept === 0 ? "off" : undefined}>
                      <Check size={16} aria-hidden />{" "}
                      {p.backupsKept === 0 ? t.plans.noBackups : format(t.plans.backups, { n: p.backupsKept })}
                    </li>
                  </ul>
                  <Link className={`button${recommended ? "" : " secondary"}`} href={start}>
                    {p.id === "FREE" ? h.startFree : h.choosePlan}
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="pay-methods muted">
            <CreditCard size={16} aria-hidden /> {h.paymentMethods}
          </p>
          <p className="compare-link">
            <Link href="/porownanie">{h.compareLink}</Link>
          </p>
          <RamCalculator
            t={h}
            planNames={t.plans}
            prices={Object.fromEntries(plans.map((p) => [p.id, formatPrice(p.price[currency], currency, locale)])) as Record<Plan, string>}
            locale={locale}
            start={start}
          />
        </div>
      </section>

      <section className="section invite-section" id="polecaj">
        <div className="container">
          <div className="invite-band">
            <span className="invite-band-icon"><Gift size={30} aria-hidden /></span>
            <div>
              <h2>{h.inviteTitle}</h2>
              <p className="muted">{format(h.inviteText, { days: REFERRAL_DAYS, min: REFERRAL_MIN_DAYS })}</p>
            </div>
            <Link className="button large" href={session?.user ? "/dashboard/invite" : "/signup"}>
              {session?.user ? h.inviteButton : h.inviteSignUp}
            </Link>
          </div>
        </div>
      </section>

      <section className="section invite-section" id="prezent">
        <div className="container">
          <div className="invite-band">
            <span className="invite-band-icon"><Gift size={30} aria-hidden /></span>
            <div>
              <h2>{t.gifts.homeTitle}</h2>
              <p className="muted">{t.gifts.homeText}</p>
            </div>
            <Link className="button large" href="/prezent">
              {t.gifts.homeButton}
            </Link>
          </div>
        </div>
      </section>

      <section className="section alt" id="sprzet">
        <div className="container stack-large">
          <header className="section-head">
            <h2 className="display">{h.hardwareTitle}</h2>
            <p className="muted">{h.hardwareSubtitle}</p>
          </header>
          <ul className="hardware-grid">
            {([["where", MapPin], ["cores", Cpu], ["backups", Archive], ["restart", RotateCcw]] as const).map(([key, Icon]) => (
              <li key={key} className="hardware-item">
                <span className="hardware-icon"><Icon size={24} aria-hidden /></span>
                <strong>{h.hardware[key].title}</strong>
                <span className="muted small">{h.hardware[key].text}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>


      {/* Guides are in Polish only; they also give Google more pages about Minecraft servers. */}
      {locale === "pl" && (
        <section className="section" id="poradniki">
          <div className="container">
            <header className="section-head">
              <h2 className="display">Poradniki</h2>
              <p className="muted">Jak założyć serwer, dołączyć z telefonu, dodać pluginy i mody i co zrobić, gdy serwer laguje.</p>
            </header>
            <div className="home-guides">
              {guides().slice(0, 6).map((g) => (
                <Link key={g.slug} href={`/poradniki/${g.slug}`} className="card guide-card">
                  <h3>{g.h1}</h3>
                  <p className="muted small">{g.description}</p>
                </Link>
              ))}
            </div>
            <p className="muted home-guides-more">
              <Link href="/poradniki">Wszystkie poradniki</Link> · <Link href="/faq">Najczęstsze pytania</Link> ·{" "}
              <Link href="/gry">Gry, które hostujemy</Link> · <Link href="/narzedzia">Darmowe narzędzia</Link>
            </p>
          </div>
        </section>
      )}

      <section className="section hunt-spot" id="faq">
        {pumpkin("faq")}
        <div className="container narrow-container">
          <header className="section-head">
            <h2 className="display">{h.faqTitle}</h2>
          </header>
          <div className="faq">
            {faq.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p className="muted">{item.a}</p>
              </details>
            ))}
          </div>
          {/* Lets Google show these questions under the site in search results. */}
          <JsonLd
            data={{
              "@context": "https://schema.org",
              "@type": "FAQPage",
              mainEntity: faq.map((item) => ({ "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a } })),
            }}
          />
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="cta-band">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/art/block-grass.svg" alt="" width={72} height={72} />
            <div>
              <h2 className="display">{h.ctaTitle}</h2>
              <p>{h.ctaText}</p>
            </div>
            <Link className="button large light" href={start}>{h.cta}</Link>
          </div>
        </div>
      </section>
    </main>
  );
}
