const asset = (name: string) => `${import.meta.env.BASE_URL}cards/${name}.png`

export const CARDS = [
  { id: 'love', title: 'I · Love', image: asset('01-love') },
  { id: 'hope', title: 'II · Hope', image: asset('02-hope') },
  { id: 'light', title: 'III · Light', image: asset('03-light') },
  { id: 'abundance', title: 'IV · Abundance', image: asset('04-abundance') },
  { id: 'freedom', title: 'V · Freedom', image: asset('05-freedom') },
  { id: 'luck', title: 'VI · Luck', image: asset('06-luck') },
] as const

export type CardId = typeof CARDS[number]['id']
export const CARD_BACK = asset('card-back')
export const ALL_IMAGES = [...CARDS.map(card => card.image), CARD_BACK]
