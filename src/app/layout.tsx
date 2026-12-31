import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import Link from "next/link";
import Script from "next/script";
import { Ghost, LayoutGrid, LogOut, Megaphone } from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource/jersey-10/latin.css";
import "@fontsource/jersey-10/latin-ext.css";
import { auth } from "@/auth";
import Logo from "@/components/Logo";
import PreferencesPicker from "@/components/PreferencesPicker";
import ServiceWorker from "@/components/ServiceWorker";
import HelpBubble from "@/components/HelpBubble";
import PhoneMenu from "@/components/PhoneMenu";
import RouteProgress from "@/components/RouteProgress";
import ActionNudge from "@/components/ActionNudge";
import UiFeel from "@/components/UiFeel";
import HalloweenDecor from "@/components/HalloweenDecor";
import { newYearOn } from "@/lib/seasonal";
import { christmasOn } from "@/lib/christmas";
import { getMessages, getPreferences } from "@/i18n/server";
import { BRAND_NAME } from "@/lib/brand";
import { siteUrl } from "@/lib/site";
import JsonLd from "@/components/JsonLd";
import { ADSENSE_CLIENT } from "@/lib/ads";
import { isAdminAccount } from "@/lib/admin";
import { adminOnline } from "@/lib/presence";
import { getAnnouncement } from "@/lib/announcement";
import { HALLOWEEN_DISCOUNT, HUNT_PUMPKINS, halloweenOn } from "@/lib/halloween";
import { BLACK_FRIDAY_DISCOUNT, BLACK_FRIDAY_END, blackFridayOn } from "@/lib/blackFriday";
import BlackFridayBar from "@/components/BlackFridayBar";
import { format } from "@/i18n/messages";
import { CHAT_RATE, MAX_LENGTH } from "@/lib/support";
import { lobbyOn } from "@/lib/lobby";
import { LOBBY_MAX_LENGTH } from "@/lib/lobbyFilter";
import { logOut } from "./actions";
import { mcoinShopOn } from "@/lib/mcoins";
import "./globals.css";

export const viewport: Viewport = { themeColor: "#0b0f14" };

export async function generateMetadata(): Promise<Metadata> {
  const [t, { locale }] = await Promise.all([getMessages(), getPreferences()]);
  // Brand last: Google weighs the first words, and people search "hosting Minecraft", not the brand.
  const title = `${t.meta.title} · ${BRAND_NAME}`;
  return {
    metadataBase: new URL(siteUrl()),
    title: { default: title, template: `%s · ${BRAND_NAME}` },
    description: t.meta.description,
    // Added to an iPhone's home screen, the site opens full screen as "MCHosting".
    appleWebApp: { capable: true, title: BRAND_NAME, statusBarStyle: "black" },
    // Lets Google AdSense confirm the site belongs to our account.
    other: { "google-adsense-account": ADSENSE_CLIENT },
    openGraph: {
      type: "website",
      siteName: BRAND_NAME,
      title,
      description: t.meta.description,
      locale: locale === "pl" ? "pl_PL" : "en_US",
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [{ locale, currency }, t, session, announcement] = await Promise.all([
    getPreferences(),
    getMessages(),
    auth(),
    getAnnouncement(),
  ]);
  const signedIn = !!session?.user;
  // The way to /admin shows for admin accounts even before the second step, which /admin asks for.
  const admin = session?.user?.id ? await isAdminAccount(session.user.id) : false;
  const lobby = await lobbyOn();
  // Switches itself off after the event (lib/halloween.ts).
  const halloween = halloweenOn();
  const winter = christmasOn() && !newYearOn();

  return (
    <html lang={locale}>
      <body className={halloween ? "halloween" : winter ? "winter" : undefined}>
        {/* Tells Google the site's name and logo, shown next to its search results. */}
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@graph": [
              { "@type": "Organization", name: BRAND_NAME, url: siteUrl(), logo: `${siteUrl()}/apple-icon.png` },
              { "@type": "WebSite", name: BRAND_NAME, alternateName: ["MC Hosting", "mchosting.pl"], url: siteUrl(), inLanguage: locale === "pl" ? "pl-PL" : "en" },
            ],
          }}
        />
        <ServiceWorker />
        {/* AdSense: shows Google's cookie consent message and fills the ad under the guides. */}
        <Script
          async
          src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`}
          crossOrigin="anonymous"
          strategy="afterInteractive"
        />
        <Suspense fallback={null}>
          <RouteProgress />
        </Suspense>
        <ActionNudge />
        <UiFeel />
        {halloween && <HalloweenDecor />}
        {winter && <div className="winter-edges" aria-hidden />}
        <header className="topbar">
          <div className={signedIn ? "topbar-inner signed-in" : "topbar-inner"}>
            <Logo />
            <nav className="topnav" aria-label={BRAND_NAME}>
              {/* Signed in, the bar's buttons leave room for four links only. */}
              {!signedIn && <Link href="/#gry">{t.nav.games}</Link>}
              <Link href="/#cennik">{t.nav.pricing}</Link>
              {!signedIn && <Link className="nav-wide" href="/#jak-to-dziala">{t.nav.howItWorks}</Link>}
              <Link href="/poradniki">{t.footer.guides}</Link>
              <Link href="/narzedzia">{t.nav.tools}</Link>
              <Link href="/#faq">{t.nav.faq}</Link>
              {!signedIn && <Link className="nav-wide" href="/porownanie">{t.compare.nav}</Link>}
            </nav>
            <div className="topbar-actions">
              {signedIn ? (
                <>
                  <Link className="button small" href="/dashboard" aria-label={t.nav.dashboard}>
                    <LayoutGrid size={16} aria-hidden /> <span className="hide-phone">{t.nav.dashboard}</span>
                  </Link>
                </>
              ) : (
                <>
                  <Link className="topbar-login" href="/login">{t.nav.logIn}</Link>
                  <Link className="button small hide-phone" href="/signup">{t.nav.signUp}</Link>
                </>
              )}
              <PreferencesPicker
                locale={locale}
                currency={currency}
                labels={{ language: t.nav.language, currency: t.nav.currency }}
              />
              <PhoneMenu
                t={{ open: t.nav.menu, close: t.nav.closeMenu }}
                links={[
                  { href: "/#cennik", label: t.nav.pricing },
                  { href: "/gry", label: t.nav.games },
                  { href: "/poradniki", label: t.footer.guides },
                  { href: "/narzedzia", label: t.nav.tools },
                  { href: "/#faq", label: t.nav.faq },
                  { href: "/porownanie", label: t.compare.nav },
                  ...(signedIn ? [] : [{ href: "/signup", label: t.nav.signUp }]),
                ]}
              >
                {signedIn && (
                  <form action={logOut}>
                    <button type="submit" className="secondary">
                      <LogOut size={16} aria-hidden /> {t.dashboard.logOut}
                    </button>
                  </form>
                )}
              </PhoneMenu>
              {signedIn && (
                <form action={logOut} className="logout">
                  <button type="submit" className="small secondary" aria-label={t.dashboard.logOut} title={t.dashboard.logOut}>
                    <LogOut size={16} aria-hidden /> <span className="hide-tablet">{t.dashboard.logOut}</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </header>
        {halloween && (
          <div className="announcement-bar halloween-bar" role="status">
            <Ghost size={16} aria-hidden />{" "}
            <span>
              {format(t.halloween.bar, { total: HUNT_PUMPKINS, percent: HALLOWEEN_DISCOUNT })}{" "}
              <Link href="/#halloween">{t.halloween.barLink}</Link>
            </span>
          </div>
        )}
        {blackFridayOn() && (
          <BlackFridayBar
            endsAt={BLACK_FRIDAY_END.getTime()}
            text={format(t.blackFriday.bar, { percent: BLACK_FRIDAY_DISCOUNT })}
            link={t.blackFriday.barLink}
            left={t.blackFriday.left}
          />
        )}
        {announcement && (
          <div className="announcement-bar" role="status">
            <Megaphone size={16} aria-hidden /> <span>{announcement}</span>
          </div>
        )}
        {children}
        <footer className="footer">
          <div className="container footer-grid">
            <div className="stack">
              <Logo />
              <p className="muted">{t.footer.tagline}</p>
            </div>
            <div className="footer-col">
              <p className="footer-title">{t.footer.site}</p>
              <Link href="/#gry">{t.nav.games}</Link>
              <Link href="/#cennik">{t.nav.pricing}</Link>
              <Link href="/#jak-to-dziala">{t.nav.howItWorks}</Link>
              <Link href="/#faq">{t.nav.faq}</Link>
              <Link href="/porownanie">{t.compare.nav}</Link>
              <Link href="/poradniki">{t.footer.guides}</Link>
              {locale === "pl" && (
                <>
                  <Link href="/faq">Najczęstsze pytania</Link>
                  <Link href="/gry">Gry, które hostujemy</Link>
                  <Link href="/narzedzia">Darmowe narzędzia</Link>
                </>
              )}
              <Link href="/prezent">{t.gifts.homeTitle}</Link>
              {mcoinShopOn() && <Link href="/mcoiny">{t.mcoins.nav}</Link>}
              <Link href="/aplikacja">{t.mobileApp.nav}</Link>
            </div>
            <div className="footer-col">
              <p className="footer-title">{t.legal.footerTitle}</p>
              <Link href="/regulamin">{t.legal.terms}</Link>
              <Link href="/polityka-prywatnosci">{t.legal.privacy}</Link>
              {locale === "pl" && <Link href="/o-nas">O nas</Link>}
              <Link href="/kontakt">{t.legal.contact}</Link>
            </div>
            <div className="footer-col">
              <p className="footer-title">{t.footer.account}</p>
              {signedIn ? (
                <>
                  <Link href="/dashboard">{t.nav.dashboard}</Link>
                  <Link href="/dashboard/invite">{t.creator.title}</Link>
                </>
              ) : (
                <>
                  <Link href="/login">{t.nav.logIn}</Link>
                  <Link href="/signup">{t.nav.signUp}</Link>
                </>
              )}
            </div>
          </div>
          <div className="container footer-bottom">
            <span>© {new Date().getFullYear()} {BRAND_NAME}</span>
            <span>{t.footer.disclaimer}</span>
          </div>
        </footer>
        <HelpBubble
          t={t.support}
          lobby={lobby ? { t: t.lobby, maxLength: LOBBY_MAX_LENGTH } : undefined}
          signedIn={signedIn}
          admin={admin}
          adminOnline={adminOnline()}
          maxLength={MAX_LENGTH}
          rate={CHAT_RATE}
        />
      </body>
    </html>
  );
}
