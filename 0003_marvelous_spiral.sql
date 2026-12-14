CREATE TABLE `project_customers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`ownerOpenId` varchar(64) NOT NULL,
	`project` enum('sheep','poultry') NOT NULL,
	`name` varchar(160) NOT NULL,
	`phone` varchar(32) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `project_customers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `project_customers_owner_project_idx` ON `project_customers` (`ownerOpenId`,`project`);