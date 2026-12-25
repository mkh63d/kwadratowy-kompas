import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.interval(
  "discord-retry",
  { minutes: 5 },
  internal.discord.crons.retry,
  {},
);
crons.interval(
  "entries-expire-featured",
  { minutes: 15 },
  internal.entries.crons.expireFeatured,
  {},
);
crons.daily(
  "entries-archive-past-deadline",
  { hourUTC: 3, minuteUTC: 0 },
  internal.entries.crons.archivePastDeadline,
  {},
);
crons.daily(
  "sources-health",
  { hourUTC: 6, minuteUTC: 0 },
  internal.sources.crons.checkHealth,
  {},
);

export default crons;
