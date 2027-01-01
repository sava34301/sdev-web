export type CommunitySort = 'featured' | 'popular' | 'az';
export function sortPrograms<T extends { title:string; featured?:boolean; views?:number }>(items: readonly T[], sort: CommunitySort): T[] {
  return [...items].sort((a,b) => sort === 'az' ? a.title.localeCompare(b.title) : (sort === 'popular' ? (b.views??0)-(a.views??0) : Number(!!b.featured)-Number(!!a.featured)) || a.title.localeCompare(b.title));
}
