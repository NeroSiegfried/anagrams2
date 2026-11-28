/**
 * Presentational game components (ui workstream). Pure: data + callbacks in, no fetching, no game rules.
 * Contract: docs/architecture/contracts.md §6; test ids from lib/game/testids.ts.
 */
export { Rack, type RackProps } from './rack'
export { EntrySlots, type EntrySlotsProps } from './entry-slots'
export { GameControls, type GameControlsProps } from './game-controls'
export { RoundTimer, type RoundTimerProps } from './round-timer'
export { ScoreBadge, type ScoreBadgeProps } from './score-badge'
export { WordProgress, type WordProgressProps } from './word-progress'
export { FoundWords, type FoundWordsProps } from './found-words'
export { FeedbackBanner, defaultFeedbackMessage, type FeedbackBannerProps } from './feedback-banner'
export { PlayerList, type PlayerListProps, type PlayerListLabels } from './player-list'
export { PlayerChip, type PlayerChipProps } from './player-chip'
export { Countdown, type CountdownProps } from './countdown'
export {
  ResultsHeader,
  WordGroups,
  Ranking,
  type ResultsHeaderProps,
  type WordGroupsProps,
  type WordGroupWord,
  type RankingProps,
  type RankingRow,
} from './results'
export { BoardLayout, type BoardLayoutProps } from './board-layout'
export { TileWord, type TileWordProps } from './tile-word'
export { RoomCode, type RoomCodeProps } from './room-code'
export { PointsTable, type PointsTableProps, type PointsTableRow } from './points-table'
