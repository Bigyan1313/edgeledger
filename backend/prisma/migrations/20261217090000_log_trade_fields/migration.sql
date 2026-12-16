-- The rebuilt Log Trade screen. Additions only: every column is new and
-- nullable or defaults to an empty list, so existing trades — the v1 rows
-- included — read exactly as before.

ALTER TABLE "Trade"
  ADD COLUMN "name" TEXT,
  ADD COLUMN "assetClass" TEXT,
  ADD COLUMN "tradeType" TEXT,
  ADD COLUMN "marketSession" TEXT,
  ADD COLUMN "fees" DOUBLE PRECISION,
  ADD COLUMN "grade" TEXT,
  ADD COLUMN "plannedR" DOUBLE PRECISION,
  ADD COLUMN "partialExits" JSONB,
  ADD COLUMN "addOns" JSONB,
  ADD COLUMN "mae" DOUBLE PRECISION,
  ADD COLUMN "mfe" DOUBLE PRECISION,
  ADD COLUMN "exitReason" TEXT,
  ADD COLUMN "liquidityTargets" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "confluences" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "confirmations" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "bonusConfluences" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "emotionsPositive" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "emotionsNegative" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "revengeTrade" BOOLEAN,
  ADD COLUMN "loggedAfterClose" BOOLEAN;

ALTER TABLE "Trade" ADD CONSTRAINT "Trade_assetClass_check" CHECK ("assetClass" IS NULL OR "assetClass" IN ('futures', 'forex', 'cfd', 'stocks', 'options', 'crypto'));
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_tradeType_check" CHECK ("tradeType" IS NULL OR "tradeType" IN ('scalp', 'day', 'swing'));
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_marketSession_check" CHECK ("marketSession" IS NULL OR "marketSession" IN ('asia', 'london', 'ny_am', 'ny_pm', 'none'));
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_grade_check" CHECK ("grade" IS NULL OR "grade" IN ('A+', 'A', 'B', 'C', 'F'));
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_fees_check" CHECK ("fees" IS NULL OR "fees" >= 0);
ALTER TABLE "Trade" ADD CONSTRAINT "Trade_excursion_check" CHECK (("mae" IS NULL OR "mae" >= 0) AND ("mfe" IS NULL OR "mfe" >= 0));

-- The account's own number at the broker, filled into each trade logged on it.
ALTER TABLE "Account" ADD COLUMN "brokerAccountNumber" TEXT;

-- The trader's session windows (Chicago time) and their own chip lists.
-- Null means the app's defaults.
ALTER TABLE "Profile" ADD COLUMN "sessionWindows" JSONB,
ADD COLUMN "chipOptions" JSONB;
