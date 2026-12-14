-- AlterTable
ALTER TABLE "ContentSeries" ADD COLUMN     "feedbackDecisionId" TEXT;

-- AddForeignKey
ALTER TABLE "ContentSeries" ADD CONSTRAINT "ContentSeries_feedbackDecisionId_fkey" FOREIGN KEY ("feedbackDecisionId") REFERENCES "FeedbackDecision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
