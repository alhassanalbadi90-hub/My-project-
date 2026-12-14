CREATE TABLE `ledger_entries` (
	`id` int AUTO_INCREMENT NOT NULL,
	`ownerOpenId` varchar(64) NOT NULL,
	`project` enum('farm','home','sheep','poultry') NOT NULL,
	`type` enum('income','expense','stock','sale','death','debt') NOT NULL,
	`category` varchar(160) NOT NULL,
	`amount` decimal(12,3) NOT NULL DEFAULT '0',
	`quantity` decimal(12,3) NOT NULL DEFAULT '0',
	`customer` varchar(180),
	`note` text,
	`date` varchar(10) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `ledger_entries_id` PRIMARY KEY(`id`)
);
