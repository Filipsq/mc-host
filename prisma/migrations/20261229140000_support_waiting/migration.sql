-- Help chat: who waits for a person's answer, and who hasn't been told about a message yet (src/lib/supportTell.ts).
ALTER TABLE "SupportChat" ADD COLUMN "waitingSince" TIMESTAMP(3),
ADD COLUMN "userTellFrom" TIMESTAMP(3),
ADD COLUMN "userToldAt" TIMESTAMP(3),
ADD COLUMN "staffTellFrom" TIMESTAMP(3),
ADD COLUMN "staffToldAt" TIMESTAMP(3);

CREATE INDEX "SupportChat_waitingSince_idx" ON "SupportChat"("waitingSince");

-- The chats waiting for an answer today, worked out from their messages, because the bot's and the site's
-- own messages used to end the wait. Only from the last 14 days, or with something no admin has opened:
-- older ones would bury them. A question the bot has right now isn't an admin's yet: the billing job hands
-- it over if the bot doesn't answer. Nobody gets an email about any of this.
WITH "said" AS NOT MATERIALIZED (
  SELECT m.*,
    -- The question about an unfinished payment, sent in the admin's name (paymentHelp.ts).
    m."fromStaff" AND NOT m."bot" AND (m."body" LIKE 'Cześć! 👋 Widzę, że płatność za %' OR m."body" LIKE 'Hi! 👋 I noticed your payment for %') AS "payment",
    -- The bot passing the chat to an admin, in its fixed words or its own (supportBot.ts).
    m."bot" AND (
      m."body" LIKE '🤖 %administratorowi%' OR m."body" LIKE '🤖 %to an admin%'
      OR EXISTS (SELECT 1 FROM "SupportBotCase" b WHERE b."userId" = m."chatId" AND b."result" = 'handedOver' AND b."answer" = m."body")
    ) AS "handover"
  FROM "SupportMessage" m
  WHERE m."deletedAt" IS NULL
), "asked" AS (
  -- The latest message of each user that says more than "thanks" (roughly onlyThanks.ts).
  SELECT DISTINCT ON ("chatId") "chatId", "createdAt"
  FROM "said"
  WHERE NOT "fromStaff"
    AND NOT (
      "body" !~ '[?]'
      AND lower("body") ~ '\m(dzi[eę]ki|dzi[eę]kuj[eę]|thx|thanks|thank)\M'
      AND lower("body") ~ '^\W*((dzi[eę]ki|dzi[eę]kuj[eę]|thx|thanks|thank|ok|oki|okej|super|git|bardzo|wielkie|za|pomoc|odpowied[zź]|ju[zż]|dzia[lł]a|wszystko|you|so|very|much|for|the|your|help|it|works|now)\M\W*)+$'
    )
    AND "body" !~ '^[👍🙏❤♥💚😊😁\uFE0F\s]+$'
  ORDER BY "chatId", "createdAt" DESC
)
UPDATE "SupportChat" c
SET "waitingSince" = a."createdAt"
FROM "asked" a
WHERE a."chatId" = c."userId"
  AND c."botWaitingSince" IS NULL
  AND (
    -- Nobody answered it.
    (
      (c."staffUnread" > 0 OR a."createdAt" > (now() AT TIME ZONE 'utc') - INTERVAL '14 days')
      AND NOT EXISTS (SELECT 1 FROM "said" s WHERE s."chatId" = c."userId" AND s."fromStaff" AND NOT s."payment" AND NOT s."handover" AND s."createdAt" > a."createdAt")
    )
    -- Or the bot passed the chat on and no admin has written since, nor did the bot answer that question late.
    OR EXISTS (
      SELECT 1 FROM "said" h
      WHERE h."chatId" = c."userId" AND h."handover"
        AND (c."staffUnread" > 0 OR h."createdAt" > (now() AT TIME ZONE 'utc') - INTERVAL '14 days')
        AND NOT EXISTS (SELECT 1 FROM "said" s WHERE s."chatId" = c."userId" AND s."fromStaff" AND NOT s."bot" AND NOT s."payment" AND s."createdAt" > h."createdAt")
        AND NOT EXISTS (SELECT 1 FROM "SupportBotCase" b WHERE b."userId" = c."userId" AND b."result" = 'answered' AND b."askedAt" < h."createdAt" AND b."answeredAt" > h."createdAt")
    )
  );
