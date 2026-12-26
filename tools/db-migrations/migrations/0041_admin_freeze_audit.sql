ALTER TABLE "admin"."access_audit" DROP CONSTRAINT "access_audit_action_check";--> statement-breakpoint
ALTER TABLE "admin"."access_audit" DROP CONSTRAINT "access_audit_shape_check";--> statement-breakpoint
ALTER TABLE "admin"."access_audit" ADD CONSTRAINT "access_audit_action_check" CHECK ("admin"."access_audit"."action" in ('account.summary.read', 'account.usage.read', 'account.allowance.set', 'platform.freeze.set'));--> statement-breakpoint
ALTER TABLE "admin"."access_audit" ADD CONSTRAINT "access_audit_shape_check" CHECK (("admin"."access_audit"."outcome" = 'disclosure-authorized' and "admin"."access_audit"."coverage" = 'subject'
          and "admin"."access_audit"."subject_user_id" is not null
          and "admin"."access_audit"."action" in ('account.summary.read', 'account.usage.read'))
        or ("admin"."access_audit"."outcome" = 'disclosure-authorized' and "admin"."access_audit"."coverage" = 'empty-list'
          and "admin"."access_audit"."subject_user_id" is null and "admin"."access_audit"."action" in ('account.summary.read', 'account.usage.read'))
        or ("admin"."access_audit"."outcome" = 'mutation-authorized' and "admin"."access_audit"."coverage" = 'platform'
          and "admin"."access_audit"."subject_user_id" is null and "admin"."access_audit"."action" = 'platform.freeze.set')
        or ("admin"."access_audit"."outcome" = 'mutation-authorized' and "admin"."access_audit"."coverage" = 'subject'
          and "admin"."access_audit"."subject_user_id" is not null and "admin"."access_audit"."action" = 'account.allowance.set')
        or ("admin"."access_audit"."outcome" = 'denied' and "admin"."access_audit"."coverage" = 'denial'
          and "admin"."access_audit"."subject_user_id" is null));