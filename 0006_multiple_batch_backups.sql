DROP INDEX `backup_archives_owner_period_idx` ON `backup_archives`;
--> statement-breakpoint
CREATE INDEX `backup_archives_owner_period_idx` ON `backup_archives` (`ownerOpenId`,`period`);
