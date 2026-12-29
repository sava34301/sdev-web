/** A cheap sign that a classic or `!#ai` program may use records, tasks, tests and the like. */
const CLASSIC_HINT = /^[ \t]*(?:once[ \t]+record|record|choice|type|service|layer|bundle|model|test|defer|errdefer|provide|fail|check|trait|implement|use)[ \t]+\S|\b(?:returns|needs|fails|requires|ensures)[ \t]+\S|\?\?|[\p{L}\p{N}_)\]]\?|\.\.|->|:[ \t]*(?:number|decimal|text|truth|tome|anything|list|maybe|function|any)\b|\b(?:together|race|all|within|channel|wait)\b|\b(?:shared|map_together|exact|wrapped|clamped|dbg)\(|\btodo\b/mu;

/**
 * `classicExtended` for the editor: the program in v1's spelling when it has to be compiled,
 * null when v1's interpreter runs it. The reader loads only for files that show such a sign.
 */
export async function compiledClassic(code: string): Promise<string | null> {
  return CLASSIC_HINT.test(code) ? (await import('./classic-extended')).classicExtended(code) : null;
}
