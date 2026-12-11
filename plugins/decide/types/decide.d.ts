declare module "claude-code" {
  interface PluginState {
    decide: {
      /** decide's headless mode for this session; absent = off. */
      headless: boolean;
      /** The user's task: the last prompt the user typed (not a bare headless switch), for the judge. */
      task: string;
    };
  }
}
