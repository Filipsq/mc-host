import Link from "next/link";
import Blank from "@/components/legal/Blank";
import { company } from "@/lib/company";
import { BRAND_NAME } from "@/lib/brand";

export default function TermsEn({ site }: { site: string }) {
  return (
    <>
      <h1>Terms of Service</h1>
      <p className="muted">
        In effect from <Blank value={company.termsDate} label="date" />. This is a translation; the{" "}
        <strong>Polish version</strong> is binding.
      </p>

      <h2>§1. General</h2>
      <ol>
        <li>
          These Terms set out how to use {BRAND_NAME} at {site} (the “Service”) and are the terms required by
          art. 8 of the Polish Act on Providing Services by Electronic Means.
        </li>
        <li>
          The Service is run by <Blank value={company.name} label="full name or company name" />,{" "}
          <Blank value={company.address} label="address" />
          {company.nip && `, tax number (NIP) ${company.nip}`} (the “Provider”). Contact:{" "}
          <Blank value={company.email} label="email address" />.
        </li>
        <li>Terms used here:
          <ul>
            <li><strong>User</strong>: a person who has created an Account;</li>
            <li>
              <strong>Consumer</strong>: a User who is a consumer under art. 22¹ of the Polish Civil Code. The rules
              for Consumers also apply to a sole trader whose contract is directly connected with their business
              but is not of a professional nature for them (art. 38a of the Consumer Rights Act);
            </li>
            <li><strong>Account</strong>: a User’s account in the Service, protected by an email address and password;</li>
            <li><strong>Server</strong>: a Minecraft game server (Java or Bedrock) a User runs in the Service;</li>
            <li>
              <strong>Plan</strong>: the Server’s resources (memory, CPU, disk space, player slots, backups) described in the{" "}
              <Link href="/#cennik">Pricing</Link>, either free or paid;
            </li>
            <li><strong>Period</strong>: prepaid time on a paid Plan: 7, 30, 60 or 90 days.</li>
          </ul>
        </li>
        <li>
          {BRAND_NAME} is not an official Minecraft product. It is not approved by or associated with Mojang
          Studios or Microsoft.
        </li>
      </ol>

      <h2>§2. Technical requirements</h2>
      <ol>
        <li>
          You need a device with internet access, an up-to-date browser with JavaScript and cookies enabled, and an
          email address. To play on a Server you need a legal copy of Minecraft in the Server’s edition.
        </li>
        <li>Users must not provide unlawful content.</li>
      </ol>

      <h2>§3. Account</h2>
      <ol>
        <li>Creating an Account is free. The Account contract starts when you sign up and runs indefinitely.</li>
        <li>
          You must be at least 13 to create an Account. A minor may buy a paid Plan only with a parent’s or legal
          guardian’s consent.
        </li>
        <li>
          You can end the Account contract at any time by emailing the Provider. Deleting an Account deletes all
          its Servers along with their worlds and backups.
        </li>
        <li>You are responsible for keeping your password secret.</li>
      </ol>

      <h2>§4. Free Plan</h2>
      <ol>
        <li>Each User can have one Server on the free Plan. The free Plan costs nothing.</li>
        <li>
          A free Server nobody has played on for 30 days is deleted with its world. At least 3 days before, the
          Provider tells the User by email; playing on the Server before that date is enough to keep it.
        </li>
        <li>
          A free Server goes to sleep when nobody has played on it for a few minutes. Java and Bedrock Servers wake up when a
          player tries to join; a Terraria Server is started with the button in the panel.
        </li>
        <li>
          The number of free Servers running at once is limited. When all slots are taken, a free Server starts
          once a slot frees up. The free Plan has no backups.
        </li>
      </ol>

      <h2>§5. Paid Plans and payments</h2>
      <ol>
        <li>
          Plan prices are listed in the <Link href="/#cennik">Pricing</Link> and are final prices, including VAT. You pay
          in the currency you choose: PLN, EUR, USD or GBP.
        </li>
        <li>
          On request, the Provider issues a VAT invoice and sends it by email. Send the request, with your invoice
          details (and, for a business, its tax ID), to <Blank value={company.email} label="email address" />.
        </li>
        <li>
          A paid Plan is paid in advance for a Period of 7, 30, 60 or 90 days, by card, BLIK or Przelewy24 (BLIK and
          Przelewy24 for payments in PLN). Payments are handled by Stripe Payments Europe, Ltd.
        </li>
        <li>
          The contract for a paid Plan is made when the payment provider confirms the payment. The Server starts
          automatically once the payment is confirmed.
        </li>
        <li>
          Plans do not renew automatically unless the User turns on automatic renewal. Paying for another Period
          before the current one ends extends it.
        </li>
        <li>
          The User can turn on automatic renewal when paying by card. The payment provider keeps the card. A day
          before the Period ends, the Provider charges the card the price of another Period of the same length on
          the current Plan, per the Price List of that day, and extends the Period. The User can turn automatic
          renewal off at any time in the panel; this does not affect a Period already paid for. If the charge
          fails, automatic renewal is turned off and the User is told by email.
        </li>
        <li>
          During a paid Period the User can also upgrade to a higher Plan without changing when the Period ends, by
          paying the difference between the two Plans’ prices for the time left in the Period (no less than the
          smallest amount the payment provider accepts). Later Periods cost the new Plan’s price.
        </li>
        <li>
          The User can add add-ons to a paid Plan (e.g. extra disk space, more backups, an own domain). An
          add-on’s price is given per 30 days and is added to the Plan’s price for every Period paid for. An add-on
          bought during a Period costs its share of that price for the time left in the Period (no less than the
          smallest amount the payment provider accepts). The own domain is the exception: bought during a Period it
          costs its 30-day price once, however much time is left in the Period. The User can turn an add-on off at any time; time already
          paid for is not refunded. With an own domain, the User is responsible for having the right to use it and
          sets its DNS records themselves.
        </li>
        <li>
          Console joining (Xbox, PlayStation, Switch) through the Server’s Xbox account is, on a paid Plan, an
          add-on as described above. On the free Plan it is a separate paid service, dearer than the add-on: its
          price is given per 30 days, it is a one-off payment (it
          does not renew by itself) and it is not added to any Period. Once the days paid for are over, the Provider
          turns the feature off and signs the Xbox account out; the User can then pay for it again. Time already paid
          for is not refunded, including when the User turns the feature off or deletes the Server. The User creates
          and signs in the Xbox account; the Provider never sees its password and is not responsible for the Xbox
          Live service or for Microsoft blocking the account.
        </li>
        <li>
          An own domain can also be paid for on a free Java Server, as a separate paid service at the add-on’s price:
          its price is given per 30 days, it is a one-off payment (it does not renew by itself) and it is not added to
          any Period. The days paid for stay when the Server moves to a paid Plan. Once they are over, the Provider
          disconnects the domain and players join with the Server’s mchosting.pl address; the User can then pay for it
          again. Time already paid for is not refunded, including when the User removes the domain or deletes the Server.
        </li>
        <li>
          When you change Plans, the unused days of your current Plan are converted into days of the new Plan by
          the ratio of their prices and added to the paid Period.
        </li>
        <li>
          When a Period ends, the Server is suspended: it stops, but its world and backups are kept. The Provider
          keeps a suspended Server’s data for at least 14 days after the Period ends and may delete it after that,
          telling the User by email at least 3 days before. Paying for a new Period before then restores the
          Server.
        </li>
        <li>
          When resources run short, a Plan may be temporarily unavailable to buy. This does not apply to extending a
          Plan you already have.
        </li>
        <li>
          A paid Plan can also be bought as a gift code on the <Link href="/prezent">Gift</Link> page. The code gives
          the chosen Plan for the chosen Period, works for 365 days after payment and can be used once: when creating
          a new Server, or for a Server you already have (a free Server then moves to that Plan; on a paid Server the
          days are converted as when changing Plans). The code cannot be exchanged for money. The buyer has the right
          of withdrawal (§8); once the code has been used, §8(2) applies.
        </li>
      </ol>

      <h2>§6. Servers and backups</h2>
      <ol>
        <li>
          The Provider gives you a Server with your Plan’s resources, an address to connect to, a panel to start
          and stop it, and a console.
        </li>
        <li>
          The Server’s files may take as much disk space as the Plan lists (backups don’t count). A file that
          would go over that limit can’t be uploaded. If the Server’s files grow more than 10% over the limit, the
          Server is stopped, and it can be started again once unneeded files are deleted or after moving to a
          bigger Plan.
        </li>
        <li>
          On paid Plans the Provider backs up the Server’s files once a day and keeps at most as many of the most
          recent backups as the Plan lists, up to three times the Plan’s disk space in total. You can download a backup, restore it, or make one on demand in the Server’s panel.
          Restoring a backup replaces the Server’s current files, including its worlds.
        </li>
        <li>
          Backups are stored on the same machine as the Server. We recommend downloading copies of important worlds
          regularly.
        </li>
        <li>Deleting a Server permanently deletes its world and backups. A Server on a paid Plan is gone 3 days after it is deleted; until then the User can undo it in the panel.</li>
        <li>
          The Provider works to keep Servers running without interruption but does not guarantee constant
          availability. Interruptions may come from maintenance, failures or third parties (e.g. DDoS attacks).
        </li>
      </ol>

      <h2>§7. Acceptable use</h2>
      <ol>
        <li>
          You must use your Server lawfully and in line with these Terms and the Minecraft EULA and Usage
          Guidelines, and you are responsible for the content and files on it.
        </li>
        <li>In particular, you must not:
          <ul>
            <li>share unlawful content on or through the Server;</li>
            <li>use the Server to attack other systems or send spam or malware;</li>
            <li>mine cryptocurrency, run proxy or VPN servers, or otherwise use it for anything other than the game;</li>
            <li>get around the Service’s resource limits or security;</li>
            <li>resell the Service without the Provider’s consent.</li>
          </ul>
        </li>
        <li>
          If you break paragraph 2, the Provider may ask you to stop and, when the breach threatens the security of
          the Service or other Users, stop the Server immediately. For a serious or repeated breach the Provider may
          end the contract with immediate effect, giving the reason by email. The fee for the unused part of the
          Period is then refunded.
        </li>
      </ol>

      <h3 id="czat-graczy">Players’ chat</h3>
      <ol>
        <li>
          The players’ chat in the panel is a public conversation between all signed-in Users. Messages, the
          nickname and a shared Server (its name and address, only when the User adds it) are visible to everyone
          signed in.
        </li>
        <li>
          In the chat it is forbidden to insult others, swear, spam, advertise other services or share personal
          details of oneself or others (full name, phone, address, email). Links are allowed only to the Service.
        </li>
        <li>
          Other Users can report messages. The Provider moderates the chat: it may delete a message, change a
          nickname, block writing in the chat for a time or for good, or switch the chat off. A message reported
          by several people may be hidden until it is checked.
        </li>
      </ol>

      <h2>§8. Right of withdrawal</h2>
      <ol>
        <li>
          A Consumer may withdraw from a paid Plan contract without giving a reason within 14 days of making it, by
          sending a statement to the Provider’s email address before that time runs out, for example using the
          template below.
        </li>
        <li>
          A paid Server starts right after payment. Before paying, the Consumer expressly asks for the service to
          start before the withdrawal period ends. If they then withdraw, they pay for the service provided up to
          the withdrawal, in proportion to the price paid (art. 35 of the Consumer Rights Act).
        </li>
        <li>
          The Provider refunds the amount due within 14 days of receiving the statement, using the same payment
          method the Consumer used, unless the Consumer agrees to another method at no cost to them.
        </li>
        <li>
          Template: “To: <Blank value={company.name} label="full name or company name" />,{" "}
          <Blank value={company.address} label="address" />, <Blank value={company.email} label="email address" />. I
          hereby give notice that I withdraw from the contract for the following service: [Plan name] Plan for the
          Server [Server name]. Contract made on: [date]. Name and Account email: [details]. Date: [date].”
        </li>
      </ol>

      <h2>§9. Complaints</h2>
      <ol>
        <li>
          The Provider is liable to Consumers for the service conforming to the contract under chapter 5b of the
          Polish Consumer Rights Act.
        </li>
        <li>
          You can file a complaint by email to the Provider. Please include your Account email, the Server’s name
          and a description of the problem.
        </li>
        <li>The Provider answers complaints within 14 days of receiving them.</li>
        <li>
          Consumers may use out-of-court ways of handling complaints and claims, for example by asking a municipal
          or district consumer ombudsman or a regional Trade Inspection office for help. More at{" "}
          <a href="https://uokik.gov.pl" target="_blank" rel="noreferrer">uokik.gov.pl</a>.
        </li>
      </ol>

      <h2>§10. Liability</h2>
      <ol>
        <li>
          Towards Users who are not Consumers, the Provider’s liability is limited to the amount paid for the
          Server’s Plan in the last 3 months and does not cover lost profits.
        </li>
        <li>The limits in paragraph 1 do not apply to damage caused intentionally.</li>
        <li>Liability towards Consumers is governed by law.</li>
      </ol>

      <h2>§11. Personal data</h2>
      <ol>
        <li>
          How Users’ personal data is processed is described in the{" "}
          <Link href="/polityka-prywatnosci">Privacy Policy</Link>.
        </li>
        <li>
          A Server may process players’ data, such as nicknames and IP addresses in server logs. Their controller
          is the User who runs the Server. To that extent the User entrusts the Provider with processing that data
          (art. 28 GDPR) for the purpose and to the extent needed to provide the service, and the Provider:
          <ul>
            <li>processes it only to provide the service, on the User’s instruction given by using the Service;</li>
            <li>keeps it confidential and applies appropriate security measures;</li>
            <li>
              uses one sub-processor, Hetzner Online GmbH (Germany), the server provider, and will tell the User in
              advance before changing it;
            </li>
            <li>helps the User respond to data subjects’ requests and meet the obligations in art. 32–36 GDPR;</li>
            <li>deletes the data when the Server is deleted;</li>
            <li>makes available the information needed to show these obligations are met.</li>
          </ul>
        </li>
      </ol>

      <h2>§12. Changes and final provisions</h2>
      <ol>
        <li>
          The Provider may change these Terms for good reasons: changes in law, in the scope or way the services
          are provided, or in prices. Users are told by email or in the Service at least 14 days before a change
          takes effect. Paid Periods continue on the previous terms. A User who does not accept the changes may end
          the Account contract.
        </li>
        <li>
          The Provider may stop providing the services by telling Users at least 30 days in advance, and then
          refunds the fees for unused Periods.
        </li>
        <li>
          These Terms are governed by Polish law. For Consumers this does not remove the protection given by the
          mandatory laws of the country where they normally live.
        </li>
        <li>
          The Polish version of these Terms is binding. The Terms are available free of charge at{" "}
          <Link href="/regulamin">{site}/regulamin</Link> and can be saved or printed.
        </li>
      </ol>
    </>
  );
}
