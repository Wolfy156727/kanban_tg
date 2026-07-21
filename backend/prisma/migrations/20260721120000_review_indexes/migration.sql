-- Indexes for hot lookups surfaced in code review:
-- task comments/subtasks/attachments (card load) and the task timeline (audit_log).
CREATE INDEX IF NOT EXISTS "comments_taskId_createdAt_idx" ON "comments"("taskId", "createdAt");
CREATE INDEX IF NOT EXISTS "audit_log_entityType_entityId_createdAt_idx" ON "audit_log"("entityType", "entityId", "createdAt");
CREATE INDEX IF NOT EXISTS "subtasks_taskId_idx" ON "subtasks"("taskId");
CREATE INDEX IF NOT EXISTS "attachments_taskId_idx" ON "attachments"("taskId");
