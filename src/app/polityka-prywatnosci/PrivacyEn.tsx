import Link from "next/link";
import Blank from "@/components/legal/Blank";
import { company } from "@/lib/company";
import { BRAND_NAME } from "@/lib/brand";

export default function PrivacyEn({ site }: { site: string }) {
  return (
    <>
      <h1>Privacy Policy</h1>
      <p className="muted">
        In effect from <Blank value={company.termsDate} label="date" />. This is a translation; the{" "}
        <strong>Polish version</strong> is binding.
      </p>

      <h2>1. Who processes your data</h2>
      <p>
        The controller of personal data in {BRAND_NAME} ({site}) is{" "}
        <Blank value={company.name} label="full name or company name" />,{" "}
        <Blank value={company.address} label="address" />
        {company.nip && `, tax number (NIP) ${company.nip}`}. For anything about your data, write to{" "}
        <Blank value={company.email} label="email address" />.
      </p>

      <h2>2. What data and why</h2>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Data</th>
              <th>Purpose</th>
              <th>Legal basis (GDPR)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Email address, password (stored as a hash, never in plain text), chosen language, date you accepted the Terms, and your Google account ID when you log in with Google</td>
              <td>Creating and running your Account, including sending password reset links and emails about payments and the end of a paid Period</td>
              <td>art. 6(1)(b): performing the contract</td>
            </tr>
            <tr>
              <td>Your device’s notification address (only if you turn on notifications in the panel)</td>
              <td>Notifications on your phone or computer about payments, the end of a Period and chat replies</td>
              <td>art. 6(1)(b): performing the contract</td>
            </tr>
            <tr>
              <td>Email address, device notification address, when your Server was last played on</td>
              <td>A reminder when nobody has played on your Server for a few days; turn it off with the link in that email</td>
              <td>art. 6(1)(f): legitimate interest (information about the service you use)</td>
            </tr>
            <tr>
              <td>Servers: name, address, edition, Plan, world, backups, console logs</td>
              <td>Providing server hosting</td>
              <td>art. 6(1)(b): performing the contract</td>
            </tr>
            <tr>
              <td>The email address of a person a Server’s owner let into its panel, and what they may do there</td>
              <td>Letting that person into the Server’s panel and sending them an invitation</td>
              <td>art. 6(1)(f): legitimate interest (sharing the Server at its owner’s request)</td>
            </tr>
            <tr>
              <td>The server description typed into the AI creator</td>
              <td>Picking server settings at the User’s request</td>
              <td>art. 6(1)(b): performing the contract</td>
            </tr>
            <tr>
              <td>Payments: Plan, amount, currency, status, Stripe or CashBill payment ID</td>
              <td>Settling payments and tax obligations</td>
              <td>art. 6(1)(b) and (c): contract and legal obligation</td>
            </tr>
            <tr>
              <td>IP addresses in technical logs</td>
              <td>Security, detecting abuse and failures</td>
              <td>art. 6(1)(f): legitimate interest</td>
            </tr>
            <tr>
              <td>Contents of emails, chat messages in the panel (pictures and files included), complaints and withdrawals</td>
              <td>Replying, handling complaints and withdrawals</td>
              <td>art. 6(1)(b), (c) and (f)</td>
            </tr>
            <tr>
              <td>Players’ chat: nickname, message contents, a shared Server (name and address), tags and reactions, message reports</td>
              <td>A public conversation between Users and its moderation (deleting messages, muting)</td>
              <td>art. 6(1)(b) and (f): the contract and legitimate interest (Users’ safety)</td>
            </tr>
            <tr>
              <td>Data needed in a dispute</td>
              <td>Establishing, pursuing or defending claims</td>
              <td>art. 6(1)(f): legitimate interest</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        We never see your card details: you enter them on Stripe’s payment page. If you turn on automatic renewal, Stripe keeps the card and we store only its brand and last four digits. We do not profile you or make
        automated decisions about you.
      </p>

      <h2>3. Do you have to give us data</h2>
      <p>
        Giving your email and password is voluntary, but you can’t create an Account without them. You can’t buy a
        paid Plan without payment data.
      </p>

      <h2>4. Who we share data with</h2>
      <ul>
        <li>
          <strong>Hetzner Online GmbH</strong> (Germany): the provider of the servers the Service and game Servers
          run on; data is stored in Germany.
        </li>
        <li>
          <strong>netcup GmbH</strong> (Germany): the provider of the servers some of the game Servers run on.
        </li>
        <li>
          <strong>CashBill S.A.</strong> (Poland): payments by BLIK, bank transfer and paysafecard. We send it the amount, the payment
          title and the payer’s e-mail address.
        </li>
        <li>
          <strong>Stripe Payments Europe, Ltd.</strong> (Ireland): payment processing. Stripe may transfer data to
          Stripe, Inc. in the USA under the European Commission’s EU-US Data Privacy Framework decision or standard
          contractual clauses.
        </li>
        <li>
          <strong>Brevo</strong> (France): sending the Service’s emails, such as password reset links and reminders before a Period ends; data is
          stored in the European Union.
        </li>
        <li>
          <strong>Google Ireland Limited</strong> (Ireland): only when you log in with Google. Google confirms who you
          are and gives us your email address and Google account ID; we never see your Google password.
        </li>
        <li>
          <strong>Google Ireland Limited</strong> (Ireland), Google AdSense: ads on the Service’s public pages. Your
          browser then connects to Google, which receives data such as your IP address, browser details and the address
          of the page you visit (see section 7). We do not give Google your email address or server data for advertising.
          Google may transfer data to Google LLC in the USA under the EU-US Data Privacy Framework.
        </li>
        <li>
          <strong>Microsoft Ireland Operations Limited</strong> (Ireland), the Xbox Live service: only when a server’s owner
          turns on console joining. The owner signs the server’s Xbox account in with Microsoft directly (we never see the
          password), and the program next to the server keeps only the sign-in token and the gamertags and Xbox IDs of players
          who added that account as a friend, to accept their requests and remove them after 30 days without playing. Turning
          the feature off deletes this data.
        </li>
        <li>
          <strong>Anthropic</strong> (USA): the Claude AI model that picks server settings in the AI creator and, in the
          paid AI assistant, carries out the server owner&apos;s requests. The creator only receives the description typed
          into it. The assistant receives the chat with it and what it needs to work on the server: settings, the list of
          plugins and mods, part of the console (which may include players&apos; nicknames). Neither receives the email
          address or other Account data. Data is transferred to the USA under standard contractual clauses.
        </li>
        <li>
          <strong>OpenBot</strong>: the admin’s AI assistant that answers simple questions in the help chat. It
          receives the conversation and your servers’ details (names, settings, state, console), not your email
          address. It passes harder questions to the admin, and you can ask for a person at any time.
        </li>
        <li>
          <strong>Google</strong> (Gemini, USA) or <strong>Anthropic</strong> (Claude, USA): the AI model of the help
          bot built into the site, used when OpenBot doesn’t answer. It receives the same data as OpenBot, not your
          email address. On free Gemini access Google may use this data to improve its services. Data is transferred
          to the USA under standard contractual clauses.
        </li>
        <li>
          Your browser’s or phone’s notification service (such as Google for Chrome and Android, Apple for iPhone,
          Mozilla for Firefox), only if you turn on notifications in the panel. It delivers them to your device; the
          notification’s content is encrypted and the service can’t read it.
        </li>
        <li>The email provider we use to answer messages.</li>
        <li>Public authorities, when the law requires it.</li>
      </ul>

      <h2>5. How long we keep data</h2>
      <ul>
        <li>Account data: until the Account is deleted, then until any claims would be time-barred.</li>
        <li>
          Servers, worlds and backups: until the Server is deleted. A suspended Server’s data is kept for at least
          14 days after its paid Period ends and may be deleted after that.
        </li>
        <li>Payment data: 5 years from the end of the year of payment (tax law).</li>
        <li>Technical logs: continuously replaced by newer entries, and deleted at the latest with the Server.</li>
        <li>Correspondence: while the matter is handled, then until any claims would be time-barred.</li>
        <li>Chat messages in the panel, with the pictures and files sent: until the Account is deleted or an administrator deletes the message.</li>
        <li>
          Players’ chat: messages and reports for up to 90 days after sending, less if an administrator deletes the
          message or the User deletes the Account. All signed-in Users see the messages, but only with the nickname,
          never the email address.
        </li>
        <li>A device’s notification address: until you turn notifications off, log out on that device or delete the Account.</li>
        <li>A friend’s access to a Server: until the owner removes it, the friend leaves the Server, or the Server is deleted.</li>
      </ul>

      <h2>6. Your rights</h2>
      <p>
        You have the right to access, correct, delete, restrict and port your data, and to object when we process it
        on the basis of legitimate interest. To use these rights, write to the address in section 1. You can also
        complain to the Polish data protection authority, Prezes Urzędu Ochrony Danych Osobowych (ul. Stawki 2,
        00-193 Warszawa,{" "}
        <a href="https://uodo.gov.pl" target="_blank" rel="noreferrer">uodo.gov.pl</a>), or the authority where you
        live.
      </p>

      <h2>7. Cookies</h2>
      <p>Our own cookies are ones the Service needs to work:</p>
      <ul>
        <li><code>authjs.session-token</code>: keeps you logged in (up to 30 days);</li>
        <li><code>authjs.csrf-token</code>, <code>authjs.callback-url</code>, <code>authjs.pkce.code_verifier</code>: protect logging in (also with Google);</li>
        <li><code>locale</code>, <code>currency</code>: remember your language and currency (1 year);</li>
        <li><code>push</code>: once you turn on notifications, tells which device stops getting them when you log out (1 year).</li>
      </ul>
      <p>
        We use no analytics cookies. Stripe’s payment page sets its own cookies, described in Stripe’s privacy policy.
      </p>
      <p>
        <strong>Google ads.</strong> The Service uses Google AdSense. Third-party vendors, including Google, use cookies
        (and similar technologies) to serve ads based on a user’s prior visits to this Service or other websites.
        Google’s advertising cookies let Google and its partners choose ads, limit how often they appear, measure them
        and detect abuse. The legal basis is your consent (Art. 6(1)(a) GDPR) where the law requires it. You can refuse
        or withdraw it, and the Service works the same.
      </p>
      <ul>
        <li>
          Turn off personalised ads in{" "}
          <a href="https://adssettings.google.com" target="_blank" rel="noreferrer">Google’s Ads Settings</a>, and ads
          from other vendors at{" "}
          <a href="https://www.youronlinechoices.com" target="_blank" rel="noreferrer">youronlinechoices.com</a>.
        </li>
        <li>
          How Google uses this data:{" "}
          <a href="https://policies.google.com/technologies/partner-sites" target="_blank" rel="noreferrer">
            policies.google.com/technologies/partner-sites
          </a>.
        </li>
        <li>You can also delete or block cookies in your browser’s settings.</li>
      </ul>

      <h2>8. Players on servers</h2>
      <p>
        Minecraft servers log players’ nicknames and IP addresses. The owner of each Server decides about its
        players’ data and is its controller; we process it on their behalf (see §11 of the{" "}
        <Link href="/regulamin">Terms</Link>). For questions about that data, contact the Server’s owner. Our system
        that routes players to Java servers may record a player’s IP address in technical logs (for example when
        waking a server) for security and troubleshooting.
      </p>

      <h2>9. Changes</h2>
      <p>We announce changes to this Privacy Policy in the Service, and important ones by email too.</p>
    </>
  );
}
