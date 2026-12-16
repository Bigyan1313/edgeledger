-- A day the trader chose not to trade, and how it went. Additions only.
CREATE TABLE "NoTradeDay" (
    "id"          SERIAL NOT NULL,
    "userId"      INTEGER NOT NULL,
    "date"        TEXT NOT NULL,
    "outcome"     TEXT NOT NULL,
    "notes"       TEXT,
    "screenshots" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3),

    CONSTRAINT "NoTradeDay_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "NoTradeDay_userId_date_key" ON "NoTradeDay"("userId", "date");
ALTER TABLE "NoTradeDay" ADD CONSTRAINT "NoTradeDay_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "NoTradeDay" ADD CONSTRAINT "NoTradeDay_outcome_check" CHECK ("outcome" IN ('followed_rules', 'missed_trade', 'day_off'));
ALTER TABLE "NoTradeDay" ADD CONSTRAINT "NoTradeDay_date_check" CHECK ("date" ~ '^\d{4}-\d{2}-\d{2}$');
