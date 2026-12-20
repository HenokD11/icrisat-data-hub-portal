import type { Config } from "@react-router/dev/config";

export default {
  ssr: true, // search and dataset pages must work without JavaScript (docs/PORTAL.md principle 2)
} satisfies Config;
