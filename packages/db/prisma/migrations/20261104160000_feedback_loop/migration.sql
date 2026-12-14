-- AlterTable
ALTER TABLE "ContentPlan" ADD COLUMN     "feedbackRequestDigest" TEXT,
ADD COLUMN     "feedbackRequestKey" TEXT,
ADD COLUMN     "feedbackReviewId" TEXT;

-- AlterTable
ALTER TABLE "ContentPlanItem" ADD COLUMN     "feedbackDecisionId" TEXT;

-- AlterTable
ALTER TABLE "ContentProject" ADD COLUMN     "feedbackDecisionId" TEXT;

-- AlterTable
ALTER TABLE "Topic" ADD COLUMN     "feedbackDecisionId" TEXT;

-- CreateTable
CREATE TABLE "FeedbackReview" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "requestDigest" TEXT NOT NULL,
    "parentReviewId" TEXT,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "policyVersion" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FeedbackReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeedbackDecision" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "recommendedAction" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "evidenceDigest" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,

    CONSTRAINT "FeedbackDecision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FeedbackReview_workspaceId_createdAt_idx" ON "FeedbackReview"("workspaceId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FeedbackReview_workspaceId_requestKey_key" ON "FeedbackReview"("workspaceId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "FeedbackDecision_reviewId_projectId_key" ON "FeedbackDecision"("reviewId", "projectId");

-- CreateIndex
CREATE UNIQUE INDEX "ContentPlan_workspaceId_feedbackRequestKey_key" ON "ContentPlan"("workspaceId", "feedbackRequestKey");

-- AddForeignKey
ALTER TABLE "Topic" ADD CONSTRAINT "Topic_feedbackDecisionId_fkey" FOREIGN KEY ("feedbackDecisionId") REFERENCES "FeedbackDecision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentProject" ADD CONSTRAINT "ContentProject_feedbackDecisionId_fkey" FOREIGN KEY ("feedbackDecisionId") REFERENCES "FeedbackDecision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentPlan" ADD CONSTRAINT "ContentPlan_feedbackReviewId_fkey" FOREIGN KEY ("feedbackReviewId") REFERENCES "FeedbackReview"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentPlanItem" ADD CONSTRAINT "ContentPlanItem_feedbackDecisionId_fkey" FOREIGN KEY ("feedbackDecisionId") REFERENCES "FeedbackDecision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackReview" ADD CONSTRAINT "FeedbackReview_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackReview" ADD CONSTRAINT "FeedbackReview_parentReviewId_fkey" FOREIGN KEY ("parentReviewId") REFERENCES "FeedbackReview"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackDecision" ADD CONSTRAINT "FeedbackDecision_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "FeedbackReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeedbackDecision" ADD CONSTRAINT "FeedbackDecision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ContentProject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
