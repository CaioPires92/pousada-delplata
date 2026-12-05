-- AlterTable (aditiva): marca de quando o post entrou em PUBLISHING, para destravar
-- publicação interrompida (função cortada no meio) em vez de deixá-la parada para sempre.
ALTER TABLE "SocialPost" ADD COLUMN "publishingSince" DATETIME;
