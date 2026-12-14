CREATE TABLE `backup_archives` (
	`id` int AUTO_INCREMENT NOT NULL,
	`ownerOpenId` varchar(64) NOT NULL,
	`objectKey` varchar(512) NOT NULL,
	`fileName` varchar(160) NOT NULL,
	`period` varchar(7) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `backup_archives_id` PRIMARY KEY(`id`),
	CONSTRAINT `backup_archives_owner_period_idx` UNIQUE(`ownerOpenId`,`period`)
);
--> statement-breakpoint
CREATE TABLE `scheduled_backups` (
	`id` int AUTO_INCREMENT NOT NULL,
	`ownerOpenId` varchar(64) NOT NULL,
	`taskUid` varchar(128) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `scheduled_backups_id` PRIMARY KEY(`id`),
	CONSTRAINT `scheduled_backups_owner_idx` UNIQUE(`ownerOpenId`),
	CONSTRAINT `scheduled_backups_task_idx` UNIQUE(`taskUid`)
);
--> statement-breakpoint
CREATE INDEX `backup_archives_owner_created_idx` ON `backup_archives` (`ownerOpenId`,`createdAt`);