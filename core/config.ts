type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Where logs are and what tokens cost. Everything else, such as filters, would change or break our reports. */
const DATA_OPTIONS = ['pricingOverrides', 'speed', 'openClawPath', 'piAgentDir', 'piPath']

export function keepDataOptions(config: Json): Json {
  const mapObjects = (value: unknown, change: (item: Json) => Json) =>
    Object.fromEntries(Object.entries(isObject(value) ? value : {}).flatMap(([key, item]) => isObject(item) ? [[key, change(item)]] : []))
  const options = (value: Json) => Object.fromEntries(Object.entries(value).filter(([key]) => DATA_OPTIONS.includes(key)))
  // { defaults, commands: { name: options } }, both at the top and inside each agent; pi also has stores
  const section = (value: Json): Json => ({
    ...(isObject(value.defaults) && { defaults: options(value.defaults) }),
    ...(isObject(value.commands) && { commands: mapObjects(value.commands, options) }),
    ...(value.stores !== undefined && { stores: value.stores }),
  })
  const { defaults: _defaults, commands: _commands, ...agents } = config
  return { ...section(config), ...mapObjects(agents, section) }
}

/** The text for our copy of the user's own config: the first valid one, as ccusage does, with only the usable options. */
export function usableConfig(texts: string[]): string {
  for (const text of texts) {
    try {
      const config: unknown = JSON.parse(text)
      if (isObject(config)) return JSON.stringify(keepDataOptions(config))
    } catch { /* ccusage tries the next one too */ }
  }
  return '{}'
}
