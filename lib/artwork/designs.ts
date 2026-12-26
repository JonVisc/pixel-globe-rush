// Original 64-unit SVG silhouettes and details, back to front. Each layer uses
// a palette slot so the same vectors can be printed or painted on the grid.
type Ink = "ink" | "paper" | "base" | "shade" | "accent" | "light";
export type Layer = [Ink, string];
type Design = { name: string; layers: Layer[] };

export function dot(x: number, y: number, radius: number) {
  const diameter = radius * 2;
  return `M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${diameter} 0a${radius} ${radius} 0 1 0 -${diameter} 0`;
}

function eye(x: number, y: number, r = 5): Layer[] {
  return [["ink", dot(x, y, r)], ["paper", dot(x - 1, y - 1, r * 0.38)]];
}

export const designs: Design[] = [
  { name: "Canopy toucan", layers: [
    ["ink", "M7 58L13 37Q7 10 26 8Q60 5 61 34Q56 28 39 29Q44 54 25 54L20 61Z"],
    ["base", "M13 49L18 36Q12 13 28 12L36 23Q44 47 23 51Z"],
    ["paper", "M29 14Q21 18 27 30T27 50Q41 46 35 22Z"],
    ["accent", "M28 11Q55 7 58 29Q47 23 33 26Z"],
    ["light", "M30 12Q43 9 51 17L32 20Z"],
    ["shade", "M18 30Q33 31 20 47L14 49Z"],
    ["ink", "M52 18L58 18L60 29L51 25Z"], ...eye(23, 21)
  ] },
  { name: "Copper fox", layers: [
    ["ink", "M5 6L24 16H40L59 6L55 33L61 41L32 59L3 41L9 33Z"],
    ["base", "M10 13L22 21Q32 17 42 21L54 13L50 35L55 40L32 54L9 40L14 35Z"],
    ["shade", "M14 19L22 25L16 30ZM50 19L42 25L48 30ZM32 22L38 35L32 45Z"],
    ["paper", "M8 39Q20 34 32 45Q44 34 56 39L32 55Z"],
    ["ink", "M25 44H39L32 51Z"], ...eye(21, 33, 4), ...eye(43, 33, 4)
  ] },
  { name: "Moon jelly", layers: [
    ["ink", "M5 35C3 -5 61 -5 59 35L50 38Q47 44 55 53L48 57Q39 47 43 36H37Q43 49 32 61L26 56Q35 45 29 36H22Q26 49 14 57L9 51Q18 44 14 37Z"],
    ["accent", "M13 34H19Q23 46 14 53Q20 43 13 34M29 34H35Q40 49 31 57Q36 47 29 34M45 34H50Q44 44 51 52Q41 46 45 34"],
    ["base", "M9 31C13 0 51 0 55 31Q49 37 41 30Q32 38 23 30Q15 37 9 31"],
    ["light", "M14 23Q20 8 34 12L27 16Q19 17 14 23"], ...eye(24, 25, 4), ...eye(40, 25, 4)
  ] },
  { name: "Frost penguin", layers: [
    ["accent", "M10 58Q15 47 31 52Q47 47 54 58Z"],
    ["ink", "M14 25C12 -1 52 -1 50 25L61 44L50 39Q51 56 32 56T14 39L3 44Z"],
    ["base", "M18 21Q32 -3 46 21L44 30H20Z"],
    ["paper", "M32 21C13 1 10 52 32 52S51 1 32 21"],
    ["accent", "M24 27L32 24L40 27L32 33Z"], ...eye(23, 22, 3), ...eye(41, 22, 3),
    ["shade", "M15 34Q32 39 49 34V41Q32 46 15 41Z"]
  ] },
  { name: "Reef koi", layers: [
    ["ink", "M4 14L19 24Q38 3 61 31Q42 58 19 40L4 52L9 32Z"],
    ["base", "M18 32Q36 9 56 31Q36 52 18 32M10 23L20 32L10 43L13 32Z"],
    ["accent", "M20 25L24 10Q37 10 40 18ZM29 43L45 39L31 53Z"],
    ["paper", "M27 23Q34 30 27 40L34 43Q43 32 34 19ZM45 19Q36 32 45 41L55 32Z"],
    ...eye(47, 29, 4)
  ] },
  { name: "Star courier", layers: [
    ["ink", "M17 32L7 27L23 18L31 19Q42 5 59 5Q60 23 45 34L46 42L36 57L31 46L22 44L17 40Z"],
    ["base", "M11 27L25 21L33 23L40 31L42 42L37 49L31 39Z"],
    ["paper", "M18 34Q36 8 55 9Q52 30 29 43Z"],
    ["shade", "M23 38Q43 32 55 10Q52 30 29 43Z"],
    ["accent", "M39 13L52 24Q56 16 55 9Z M18 39L4 46L13 47L5 59L21 52L20 59L28 45Z"],
    ["ink", dot(37, 26, 8)], ["light", dot(37, 26, 5)], ["paper", dot(35, 24, 2)]
  ] },
  { name: "Orbit", layers: [
    ["ink", dot(32, 32, 23)], ["base", dot(32, 32, 20)],
    ["shade", "M13 37L47 19L51 25L16 44ZM21 48L52 32Q46 59 21 48Z"],
    ["light", "M14 25L34 13L43 16L13 31Z"],
    ["ink", "M12 30Q-12 57 32 39T53 14L54 19Q62 21 32 33T11 36Z"],
    ["accent", "M14 28Q-9 52 32 36T52 16Q78 22 32 42T14 28"],
    ["paper", dot(18, 45, 2)+dot(49, 8, 3)]
  ] },
  { name: "Flying saucer", layers: [
    ["light", "M23 36H41L53 57H11Z"],
    ["ink", "M13 29Q16 5 32 5Q48 5 51 29L61 34Q58 46 32 46T3 34Z"],
    ["base", "M17 29C20 2 44 2 47 29Z"],
    ["paper", "M21 24Q26 9 37 13L30 15L25 25Z"],
    ["shade", "M6 34Q32 19 58 34Q32 51 6 34Z"],
    ["accent", dot(16,34,3)+dot(32,36,4)+dot(48,34,3)]
  ] },
  { name: "Lunar keep", layers: [
    ["ink", "M5 56V20L15 8L24 21V15L32 3L40 15V21L49 8L59 20V56Z"],
    ["base", "M9 52V23H21V32H27V18H37V32H43V23H55V52Z"],
    ["shade", "M15 23H21V52H15ZM49 23H55V52H49ZM32 18H37V31H32Z"],
    ["accent", "M6 20L15 10L23 20ZM24 16L32 5L40 16ZM41 20L49 10L58 20Z"],
    ["ink", "M25 54V44Q32 33 39 44V54Z"],
    ["paper", "M12 28H16V35H12ZM46 28H50V35H46ZM30 21H34V27H30Z"]
  ] },
  { name: "Mana flask", layers: [
    ["ink", "M21 5H43V14H40V21C70 37 53 61 32 61S-6 37 24 21V14H21Z"],
    ["paper", "M28 13H36V24C61 36 50 56 32 56S3 36 28 24Z"],
    ["base", "M13 37Q22 31 33 37T51 35Q52 55 32 55Q13 55 13 37"],
    ["shade", "M17 46Q41 52 51 37Q49 60 24 53Z"],
    ["accent", "M24 8H40V14H24Z"], ["light", dot(34,29,4)+dot(25,40,4)+dot(38,45,3)]
  ] },
  { name: "Campfire", layers: [
    ["ink", "M7 46L53 58L57 51L11 40ZM9 57L55 44L52 39L6 51Z"],
    ["shade", "M31 2Q55 21 47 26L54 21Q64 48 32 50Q1 49 11 20L18 28Q19 12 31 2"],
    ["base", "M31 9Q46 25 39 31L49 26Q52 46 32 47Q13 46 16 30L23 34Q21 22 31 9"],
    ["accent", "M32 22Q53 46 31 47Q17 46 32 22"],
    ["paper", "M32 33Q41 44 32 46Q24 44 32 33"]
  ] },
  { name: "Slice", layers: [
    ["ink", "M5 16Q31 -4 59 16L34 61Z"], ["accent", "M10 17Q31 2 54 17L34 53Z"],
    ["shade", "M8 17Q32 0 56 17L52 24Q32 12 13 24Z"],
    ["base", dot(24,26,5)+dot(40,24,5)+dot(33,39,5)],
    ["paper", "M16 15Q31 5 46 13Q27 10 16 15"], ["ink", dot(33,22,2)+dot(25,34,2)+dot(41,33,2)]
  ] },
  { name: "Strawberry", layers: [
    ["ink", "M6 23Q12 8 32 14Q53 8 58 23Q56 44 32 60Q8 44 6 23"],
    ["base", "M10 24Q16 13 32 18Q48 13 54 24Q52 43 32 55Q12 39 10 24"],
    ["shade", "M48 17Q53 33 24 48L32 55Q54 41 54 24Z"],
    ["light", "M14 10L27 13L32 3L37 13L51 9L39 19L43 25L32 20L21 25L24 18Z"],
    ["paper", dot(18,29,2)+dot(31,30,2)+dot(44,29,2)+dot(25,38,2)+dot(38,38,2)+dot(32,46,2)]
  ] },
  { name: "Sunrise ramen", layers: [
    ["ink", "M4 26H60Q57 45 42 50V56H22V50Q8 44 4 26M20 30L50 5L53 9L25 30M26 30L60 13L61 18L36 30"],
    ["accent", "M5 27Q16 15 29 21Q42 14 58 27Z"], ["paper", dot(23,21,10)],
    ["base", dot(23,21,6)+"M8 30H56Q52 48 32 48Q12 48 8 30"],
    ["shade", "M15 39H49Q42 53 23 46Z"], ["light", "M8 32H56L54 36H10Z"]
  ] },
  { name: "Wild cap", layers: [
    ["ink", "M21 34H43L47 55Q32 64 17 55Z"], ["paper", "M25 34H39L42 53Q32 58 22 53Z"],
    ["ink", "M4 34C8 -6 56 -6 60 34Q57 44 32 41Q7 44 4 34"],
    ["base", "M8 32C14 -1 50 -1 56 32Q51 40 32 36Q12 40 8 32"],
    ["shade", "M11 35Q44 35 44 12Q54 18 56 32Q49 41 11 35"],
    ["paper", dot(31,17,7)+dot(16,28,4)+dot(46,26,5)], ...eye(28,48,2), ...eye(36,48,2)
  ] },
  { name: "Alpine sun", layers: [
    ["accent", dot(36,26,21)], ["ink", "M3 53L24 12L35 32L44 20L62 53Z"],
    ["base", "M9 49L24 21L38 49ZM30 49L44 28L56 49Z"],
    ["shade", "M24 21V49H39ZM44 28V49H56Z"],
    ["paper", "M15 36L24 19L33 36L25 32L20 37L20 32ZM37 38L44 26L51 38L44 35Z"],
    ["light", "M10 55H54L44 59H19Z"]
  ] },
  { name: "Desert bloom", layers: [
    ["ink", "M24 58V44Q6 44 6 31V20Q14 12 21 20V29H24V13Q32 1 40 13V34H44V24Q51 14 58 24V34Q58 47 40 48V58Z"],
    ["base", "M28 54V40Q11 41 11 31V22H17V30Q17 34 28 34V14Q32 8 36 14V39Q49 39 49 33V25H54V34Q54 44 36 44V54Z"],
    ["light", "M29 16H32V52H29Z"], ["accent", dot(26,11,5)+dot(34,8,5)+dot(33,15,5)], ["paper", dot(30,12,3)]
  ] },
  { name: "Circuit buddy", layers: [
    ["ink", "M29 10H35V17H54V25H61V42H54V50H42V57H22V50H10V42H3V25H10V17H29Z"],
    ["base", "M14 21H50V46H14Z"], ["shade", "M14 40H50V46H14Z"],
    ["accent", dot(32,9,6)+"M6 29H11V39H6ZM53 29H58V39H53Z"],
    ["ink", "M18 25H46V38H18Z"], ["light", dot(25,31,4)+dot(39,31,4)], ["paper", "M26 41H38V44H26Z"]
  ] },
  { name: "Extra heart", layers: [
    ["ink", "M4 14H11V7H26V14H38V7H53V14H60V34H53V41H46V48H39V55H25V48H18V41H11V34H4Z"],
    ["base", "M9 18H15V12H23V18H41V12H49V18H55V31H48V38H41V45H35V50H29V45H23V38H16V31H9Z"],
    ["shade", "M48 18H55V31H48V38H41V45H35V50H29V45H23V40H33V34H41V28H48Z"],
    ["paper", "M14 19H23V24H19V30H14Z"]
  ] },
  { name: "Sky pyramid", layers: [
    ["accent", dot(41,24,19)], ["ink", "M2 52L28 10L61 52Z"],
    ["base", "M9 48L28 17L54 48Z"], ["shade", "M28 17L54 48H33Z"],
    ["paper", "M23 25L28 17L34 25Z"], ["light", "M9 55H56L47 59H20Z"]
  ] },
  { name: "Beacon", layers: [
    ["accent", "M4 9L32 17L60 9V29L32 21L4 29Z"],
    ["ink", "M18 53L23 24L18 20L32 5L46 20L41 24L46 53Z"],
    ["paper", "M23 51L27 19H37L41 51Z"], ["base", "M26 25H38L39 32H25ZM24 40H40L41 47H23Z"],
    ["light", "M5 52Q13 46 23 53T42 53T60 52L55 58H10Z"], ["accent", dot(32,18,4)]
  ] },
  { name: "Prism", layers: [
    ["ink", "M3 24L17 8H47L61 24L32 58Z"],
    ["base", "M8 24L19 12H45L56 24L32 51Z"], ["shade", "M8 24H23L32 51ZM41 24H56L32 51Z"],
    ["light", "M23 24L32 12L41 24L32 50Z"], ["paper", "M11 22L20 13H29L21 22ZM34 13H44L53 22H43Z"]
  ] },
  { name: "Night train", layers: [
    ["ink", "M4 46V24H13V13H9V7H27V13H23V24H34V10H31V5H55V10H52V39L61 48H49Q41 63 31 48H25Q16 63 8 46Z"],
    ["base", "M8 28H37V10H48V42H8Z"], ["shade", "M8 36H48V42H8Z"],
    ["light", "M39 13H46V25H39Z"], ["accent", dot(16,47,7)+dot(40,47,7)], ["ink", dot(16,47,3)+dot(40,47,3)]
  ] },
  { name: "Trade winds", layers: [
    ["ink", "M30 4H35V40H60L49 54H16L4 40H30Z"], ["paper", "M27 8V37H6Z"],
    ["base", "M37 12L57 37H37Z"], ["shade", "M11 44H53L48 50H16Z"],
    ["accent", "M34 5H51L34 13Z"], ["light", "M5 56Q12 51 22 55T42 55T59 56L54 60H9Z"]
  ] },
  { name: "Kite festival", layers: [
    ["ink", "M4 25L32 3L60 25L34 51Q41 58 48 50L57 57Q40 65 29 52Z"],
    ["paper", "M10 25L32 9L54 25L32 46Z"], ["base", "M10 25L32 9V25ZM32 25H54L32 46Z"],
    ["accent", "M10 25H32V46Z"], ["light", "M32 9L54 25H32Z"],
    ["shade", "M7 30L14 39L4 43ZM57 30L50 39L60 43Z"]
  ] }
];
