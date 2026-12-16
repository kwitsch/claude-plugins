/** A named terminal color a statustext part may use. */
export type WidgetSpaceColor = "black" | "red" | "green" | "yellow" | "blue" | "magenta" | "cyan" | "white" | "gray";

/** JSON data: the values of a press or change input. */
export type WidgetSpaceJson = string | number | boolean | null | WidgetSpaceJsonArray | { [key: string]: WidgetSpaceJson };

// WARNING: the array branch recurses through this interface; an inline Array<WidgetSpaceJson> makes PluginState hit TS2589 in other plugins' mod tests (decide/src/mod/register.test.ts).
/** A JSON array (the array branch of `WidgetSpaceJson`). */
export interface WidgetSpaceJsonArray extends Array<WidgetSpaceJson> {
  [index: number]: WidgetSpaceJson;
}

/** One string of a statustext, with its own optional style. */
export type WidgetSpacePart = { text: string; color?: WidgetSpaceColor; bold?: boolean; dim?: boolean };

/** What a button press or a checkbox change runs: a tool of the registering plugin (`mcp__<plugin>__<name>`) and its input. For a checkbox widget-space adds `checked: <new state>` to the input. */
export type WidgetSpacePress = { tool: string; input?: { [key: string]: WidgetSpaceJson } };

/** Where a widget is drawn: `toolbar` (the row above the prompt), `statusbar` (the status line) or `infobar` (the prompt hint's tail). */
export type WidgetSpaceCategory = "toolbar" | "statusbar" | "infobar";

/** A registered widget; `plugin` is the registering plugin, taken from the call's origin; `category` is where it is drawn. */
export type WidgetSpaceWidget =
  | { plugin: string; id: string; title: string; category: "toolbar" | "statusbar"; kind: "statustext"; parts: Array<WidgetSpacePart> }
  | { plugin: string; id: string; title: string; category: "toolbar"; kind: "button"; label: string; press: WidgetSpacePress }
  | { plugin: string; id: string; title: string; category: "infobar"; kind: "infotext"; text: string }
  | { plugin: string; id: string; title: string; category: "toolbar"; kind: "checkbox"; label: string; checked: boolean; onChanged: WidgetSpacePress };

/** The input of mcp__widget-space__set_widget: these fields at the top level of $.tool.call's argument, beside `tool`. */
export type WidgetSpaceSetInput = WidgetSpaceWidget extends infer W ? (W extends unknown ? Omit<W, "plugin"> : never) : never;

declare module "claude-code" {
  interface PluginState {
    "widget-space": {
      /** Registered widgets, in first-registration order (the user's order is `order`). */
      widgets: Array<WidgetSpaceWidget>;
      /** Refs (`<plugin>/<id>`) the user hid; mirrors $.store "hidden". */
      hidden: Array<string>;
      /** Refs in the user's order; mirrors $.store "order". */
      order: Array<string>;
      /** Places the user renders; mirrors $.store "enabled". */
      enabled: Array<WidgetSpaceCategory>;
      /** Places whose built-in spacer is on; mirrors $.store "spacers". */
      spacers: Array<"toolbar" | "statusbar">;
      /** Whether statusbar widgets are apart by a separator; mirrors $.store "separator". */
      separator: boolean;
      /** Whether the toolbar row has a round border; mirrors $.store "border". */
      border: boolean;
      /** The /widgets pane's active tab (session only). */
      tab: WidgetSpaceCategory;
    };
  }
}
