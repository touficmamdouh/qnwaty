CREATE TABLE `channels` (
	`owner_id` text NOT NULL,
	`id` text NOT NULL,
	`title` text NOT NULL,
	`last_fetched` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`owner_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `entries` (
	`owner_id` text NOT NULL,
	`playlist_id` text NOT NULL,
	`video_id` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`owner_id`, `playlist_id`, `video_id`),
	FOREIGN KEY (`owner_id`,`playlist_id`) REFERENCES `playlists`(`owner_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`,`video_id`) REFERENCES `videos`(`owner_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `groups` (
	`owner_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	PRIMARY KEY(`owner_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `memberships` (
	`owner_id` text NOT NULL,
	`group_id` text NOT NULL,
	`channel_id` text NOT NULL,
	PRIMARY KEY(`owner_id`, `group_id`, `channel_id`),
	FOREIGN KEY (`owner_id`,`group_id`) REFERENCES `groups`(`owner_id`,`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`,`channel_id`) REFERENCES `channels`(`owner_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `playlists` (
	`owner_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	PRIMARY KEY(`owner_id`, `id`)
);
--> statement-breakpoint
CREATE TABLE `videos` (
	`owner_id` text NOT NULL,
	`id` text NOT NULL,
	`title` text NOT NULL,
	`channel_id` text,
	`channel_title` text NOT NULL,
	`published_at` text NOT NULL,
	`added_at` text NOT NULL,
	`watched` integer DEFAULT 0 NOT NULL,
	`watch_later` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`owner_id`, `id`)
);
--> statement-breakpoint
CREATE INDEX `videos_owner_date` ON `videos` (`owner_id`,`published_at`);