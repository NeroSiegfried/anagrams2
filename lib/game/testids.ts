/**
 * data-testid contract used by the e2e/benchmark harness in bench/ (CONTRACT — see docs/architecture/contracts.md).
 * Components must render these ids (and the listed data-* attributes) so the same scripts can drive the app.
 */
export const TID = {
  // Landing
  ctaSolo: 'cta-solo', //                     <a>/<button> that starts a solo game
  ctaMultiplayer: 'cta-multiplayer', //       goes to the multiplayer hub

  // Board (solo and multiplayer)
  rack: 'rack', //                            container of the rack tiles
  rackTile: 'rack-tile', //                   <button> per tile; data-letter="a", data-used="true|false"
  entry: 'entry', //                          container of the current guess
  entrySlot: 'entry-slot', //                 one per rack position; data-letter="a" when filled, absent when empty
  submit: 'submit',
  shuffle: 'shuffle',
  clear: 'clear',
  timer: 'timer', //                          text "m:ss"; data-remaining-ms="12345"
  score: 'score', //                          data-score="12400" (raw number); visible text may be formatted ("12,400")
  foundCount: 'found-count', //               data-count="3"
  feedback: 'feedback', //                    data-kind = FeedbackKind of the latest outcome, data-nonce
  endRound: 'end-round', //                   solo: finish the round early and go to results
  results: 'results', //                      end-of-round screen/dialog container
  playAgain: 'play-again',

  // Multiplayer
  createRoom: 'create-room',
  roomCode: 'room-code', //                   text is the room code
  copyLink: 'copy-link',
  joinCodeInput: 'join-code-input',
  joinCodeSubmit: 'join-code-submit',
  playerRow: 'player-row', //                 data-player-id, data-ready, data-score, data-connected
  readyToggle: 'ready-toggle',
  startRound: 'start-round',
  countdown: 'countdown',
  rematch: 'rematch',
  leaveRoom: 'leave-room',
} as const

export type TestId = (typeof TID)[keyof typeof TID]
