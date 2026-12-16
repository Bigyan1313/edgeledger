-- Accounts can be hidden once blown or no longer used. Additive: every
-- existing account stays active.
ALTER TABLE "Account" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'active',
ADD COLUMN "statusChangedAt" TIMESTAMP(3);
ALTER TABLE "Account" ADD CONSTRAINT "Account_status_check" CHECK ("status" IN ('active', 'blown', 'inactive'));

-- One plan for the day covers every account. Existing plans were written per
-- account and stay that way (allAccounts false), governing their own day.
ALTER TABLE "TradingSession" ADD COLUMN "allAccounts" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TradingSession" ADD CONSTRAINT "TradingSession_allAccounts_check" CHECK (NOT "allAccounts" OR "accountId" IS NULL);
CREATE UNIQUE INDEX "TradingSession_userId_sessionDate_allAccounts_key" ON "TradingSession"("userId", "sessionDate") WHERE "allAccounts";

-- The cap is per account, so the count is too. accountKey 0 is "no account".
CREATE TABLE "SessionAccountTrades" (
    "sessionId"    INTEGER NOT NULL,
    "accountKey"   INTEGER NOT NULL,
    "tradesLogged" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SessionAccountTrades_pkey" PRIMARY KEY ("sessionId", "accountKey")
);
ALTER TABLE "SessionAccountTrades" ADD CONSTRAINT "SessionAccountTrades_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "TradingSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SessionAccountTrades" ADD CONSTRAINT "SessionAccountTrades_tradesLogged_check" CHECK ("tradesLogged" >= 0);
ALTER TABLE "SessionAccountTrades" ADD CONSTRAINT "SessionAccountTrades_accountKey_check" CHECK ("accountKey" >= 0);

-- Every existing plan was for one account, so its count moves over as is.
INSERT INTO "SessionAccountTrades" ("sessionId", "accountKey", "tradesLogged")
SELECT "id", COALESCE("accountId", 0), "tradesLogged" FROM "TradingSession" WHERE "tradesLogged" > 0;

-- Trades added from a broker export rather than journaled at the time.
ALTER TABLE "Trade" ADD COLUMN "importSource" TEXT;
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_importSource_check" CHECK ("importSource" IS NULL OR "importSource" IN ('tradovate_csv'));
