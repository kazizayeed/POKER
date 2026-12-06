/* ==================================================================================================
MODULE BOUNDARY: Main Table Runtime
================================================================================================== */

// CURRENT STATE: Coordinates browser-facing game flow, bots, local persistence, timers, and DOM
// effects. Showdown resolution/commit state, hand-end/next-hand transition
// state, browserless hand/tournament runners, hand-start setup, turn-action resolution,
// betting-round start state, betting-round progress decisions, and street progression decisions
// are extracted; browser orchestration remains here.
// TARGET STATE: app.js should stay as the browser-facing orchestrator only. Pure poker rules and
// state transforms should live in gameEngine.js, while reusable UI and control primitives
// should live in shared/*.
// PUT HERE: Engine orchestration, notifications, timers, local save/restore, bot playback, and
// flow-specific DOM wiring.
// DO NOT PUT HERE: Pure poker rules, reusable action math, view projection helpers, or generic
// render-only helpers.
// PREFERENCE: Extend the existing modules before introducing new ones.

/* --------------------------------------------------------------------------------------------------
Imports
---------------------------------------------------------------------------------------------------*/

import {
	chooseBotAction,
	enqueueBotAction,
	normalizeBotActionRequest,
	setBotPlaybackFast,
} from "./bot.js";
import {
	advanceDealer,
	calculateWinProbabilities,
	createBettingRoundProgressState,
	createBettingRoundStartPlan,
	createHandContextState,
	createHandEndPlan,
	createNextHandTransitionPlan,
	createPlayerSpotState,
	createShowdownCommitPlan,
	dealCommunityCardsForPhase,
	dealHoleCardsForNewHand,
	estimateHumanEquity,
	getBettingRoundStartExit,
	getBlindLevelUpdateForHand,
	getBotRevealDecision,
	getCurrentPhase,
	getHumanAdvice,
	getNextBettingRoundStep,
	getNextPhasePlan,
	getPlayerActionFollowUpEffects,
	getPlayerActionStatsContext,
	getPlayerHandStrengthLabel,
	getPlayerTournamentPlacement,
	getResolvedTurnContinuation,
	getVisibleSolvedHand,
	INITIAL_BIG_BLIND,
	INITIAL_DECK,
	INITIAL_SMALL_BLIND,
	isAllInRunout,
	postBlinds,
	recordPlayerActionStats,
	resolveShowdown,
	resolveTurnAction,
} from "./gameEngine.js";
import {
	createStatsSnapshot,
	getPlayerReadHistory,
	readPlayerProfile,
	savePlayerProfileResult,
} from "./playerProfile.js";
import {
	getPlayerActionState,
} from "./shared/actionModel.js";
import { createHumanTurnController } from "./shared/humanTurnController.js";
import { initSound, initSoundButton, playTurnChime } from "./shared/sound.js";
import { buildPublicPlayerView } from "./shared/syncViewModel.js";
import {
	clearSeatActionVisualState,
	clearChipTransferAnimation,
	clearRenderedSeat,
	renderChipStacks,
	renderChipTransferAnimation,
	renderCommunityCards as renderTableCommunityCards,
	renderHostSeat,
	renderNotificationBar,
	renderSeatActiveState,
	renderSeatActiveStates,
	renderSeatResolvedAction,
	renderSeatRotation,
	renderSeatSetupState,
} from "./shared/tableViewRenderer.js";
import { renderPlayerProfile } from "./shared/playerProfileView.js";
import { initServiceWorker } from "./serviceWorkerRegistration.js";
import { APP_VERSION, VERSION_LOG } from "./version.js";

/* --------------------------------------------------------------------------------------------------
Configuration And DOM References
---------------------------------------------------------------------------------------------------*/

const startButton = document.querySelector("#start-button");
const newRoundControls = document.querySelector("#new-round-controls");
const startButtonLabel = document.querySelector("#start-button-label");
const newRoundCountdown = document.querySelector("#new-round-countdown");
const newRoundCountdownValue = document.querySelector(
	"#new-round-countdown-value",
);
const newRoundCancelButton = document.querySelector("#new-round-cancel-button");
const instructionsButton = document.querySelector("#instructions-button");
const rotateIcons = document.querySelectorAll(".seat .rotate");
const closeButtons = document.querySelectorAll(".close");
const notification = document.querySelector("#notification");
const foldButton = document.querySelector("#fold-button");
const actionButton = document.querySelector("#action-button");
const amountControls = document.querySelector("#amount-controls");
const amountDecrementButton = document.querySelector(
	"#amount-decrement-button",
);
const statsButton = document.querySelector("#stats-button");
const profileButton = document.querySelector("#profile-button");
const logButton = document.querySelector("#log-button");
const fastForwardButton = document.querySelector("#fast-forward-button");
const potEl = document.getElementById("pot");
const tableBlinds = document.getElementById("table-blinds");
const communityCardSlots = document.querySelectorAll(
	"#community-cards .cardslot",
);
const tableRenderTarget = {
	potEl,
	chipTransferTimer: null,
	activeChipTransferId: null,
	activeChipTransferState: null,
};
const overlayBackdrop = document.querySelector("#overlay-backdrop");
const resumeGameOverlay = document.querySelector("#resume-game-overlay");
const resumeContinueButton = document.querySelector("#resume-continue-button");
const resumeNewButton = document.querySelector("#resume-new-button");
const statsOverlay = document.querySelector("#stats-overlay");
const statsCloseButton = document.querySelector("#stats-close-button");
const statsTableBody = document.querySelector("#stats-table-body");
const profileOverlay = document.querySelector("#profile-overlay");
const profileCloseButton = document.querySelector("#profile-close-button");
const profileElements = {
	groups: document.querySelector("#profile-groups"),
	history: document.querySelector("#profile-history-list"),
	groupTemplate: document.querySelector("#profile-group-template"),
	headingTemplate: document.querySelector("#profile-heading-template"),
	rowTemplate: document.querySelector("#profile-row-template"),
	cellTemplate: document.querySelector("#profile-cell-template"),
	helpTemplate: document.querySelector("#profile-help-template"),
	historyTemplate: document.querySelector("#profile-history-template"),
};
const logOverlay = document.querySelector("#log-overlay");
const logCloseButton = document.querySelector("#log-close-button");
const versionButton = document.querySelector("#version-button");
const soundButton = document.querySelector("#sound-button");
const coachButton = document.querySelector("#coach-button");
const coachPanel = document.querySelector("#coach-panel");
const coachHandEl = document.querySelector("#coach-hand");
const coachStageEls = document.querySelectorAll("#coach-stages li");
const coachAdviceEl = document.querySelector("#coach-advice");
const coachOddsEl = document.querySelector("#coach-odds");
const coachDoEl = document.querySelector("#coach-do");
const coachDontEl = document.querySelector("#coach-dont");
const COACH_STORAGE_KEY = "poker:coach:v1";
const coachState = { enabled: true, equityByPhase: {} };
const versionOverlay = document.querySelector("#version-overlay");
const versionCloseButton = document.querySelector("#version-close-button");
const versionList = document.querySelector("#version-list");
const instructionsOverlay = document.querySelector("#instructions-overlay");
const instructionsCloseButton = document.querySelector(
	"#instructions-close-button",
);
const commandMenu = document.querySelector("#command-menu");
const commandMenuInput = document.querySelector("#command-menu-input");
const commandMenuList = document.querySelector("#command-menu-list");
const toastRegion = document.querySelector("#toast-region");
const logList = document.querySelector("#log-list");
const amountSlider = document.querySelector("#amount-slider");
const amountIncrementButton = document.querySelector(
	"#amount-increment-button",
);
const sliderOutput = document.querySelector("output");
const seatRefs = Array.from(document.querySelectorAll(".seat")).map((
	seatEl,
	seatSlot,
) => ({
	seatSlot,
	seatEl,
	nameEl: seatEl.querySelector("h3"),
	totalEl: seatEl.querySelector(".chips .total"),
	betEl: seatEl.querySelector(".chips .bet"),
	stackChipEls: seatEl.querySelectorAll(".stack-visual img"),
	dealerEl: seatEl.querySelector(".dealer"),
	smallBlindEl: seatEl.querySelector(".small-blind"),
	bigBlindEl: seatEl.querySelector(".big-blind"),
	rotateEl: seatEl.querySelector(".rotate"),
	closeEl: seatEl.querySelector(".close"),
	winProbabilityEl: seatEl.querySelector(".win-probability"),
	handStrengthEl: seatEl.querySelector(".hand-strength"),
	cardEls: seatEl.querySelectorAll(".card"),
	winnerReactionEl: seatEl.querySelector(".winner-reaction"),
	winnerReactionTimer: null,
	actionLabelTimer: null,
	playerSeatIndex: null,
	clearActionLabelState: null,
	clearWinnerReactionState: null,
}));
const overlays = {
	profile: {
		el: profileOverlay,
		canOpen: () => playerProfile?.totals.tournaments > 0,
		beforeOpen: () => {
			if (shouldPauseForProfile()) {
				clearNewRoundCountdown({ notify: false });
			}
			renderPlayerProfile(profileElements, playerProfile);
		},
	},
	stats: {
		el: statsOverlay,
		beforeOpen: () => renderStatsOverlay(),
	},
	resume: {
		el: resumeGameOverlay,
		blocking: true,
	},
	log: {
		el: logOverlay,
		canOpen: () => !!logList && logList.childElementCount > 0,
	},
	version: {
		el: versionOverlay,
		beforeOpen: () => renderVersionOverlay(),
	},
	instructions: {
		el: instructionsOverlay,
	},
};

/* --------------------------------------------------------------------------------------------------
Runtime Flags And Mutable UI State
---------------------------------------------------------------------------------------------------*/

const MAX_ITEMS = 8;
const notifArr = [];
const DEFAULT_ACTION_LABEL_DURATION = 3000;
let ACTION_LABEL_DURATION = DEFAULT_ACTION_LABEL_DURATION;
const FAST_FORWARD_ACTION_LABEL_DURATION = 180;
const DEFAULT_RUNOUT_PHASE_DELAY = 3000;
let RUNOUT_PHASE_DELAY = DEFAULT_RUNOUT_PHASE_DELAY;
const FAST_FORWARD_RUNOUT_PHASE_DELAY = 320;
const FAST_FORWARD_CHIP_TRANSFER_DURATION = 160;
const FAST_FORWARD_CHIP_TRANSFER_STEPS = 8;
const DEFAULT_CHIP_TRANSFER_STEPS = 30;
const WINNER_REACTION_DURATION = 2000;
const BLIND_INCREASE_DURATION = 4000;
const NEW_ROUND_COUNTDOWN_SECONDS = 20;
const NEW_ROUND_COUNTDOWN_INTERVAL = 1000;
const SAVED_GAME_SCHEMA_VERSION = 1;
const SAVED_GAME_STORAGE_KEY = "poker:saved-game:v1";

const HISTORY_LOG = false; // Set to true to enable history logging in the console
let DEBUG_FLOW = false; // Set to true for verbose game-flow logging
const CHIP_UNIT = 10;

const speedModeParam = new URLSearchParams(globalThis.location.search).get(
	"speedmode",
);
const SPEED_MODE = speedModeParam !== null && speedModeParam !== "0" &&
	speedModeParam !== "false";
if (SPEED_MODE) {
	ACTION_LABEL_DURATION = 0;
	RUNOUT_PHASE_DELAY = 0;
	DEBUG_FLOW = true;
}

let runoutPhaseTimer = null;
let chipTransferFinishTimer = null;
let blindIncreaseTimer = null;
let newRoundCountdownTimer = null;
let newRoundCountdownSeconds = 0;
let summaryButtonsVisible = false;
let handFastForwardActive = false;
let autoplayToGameEnd = false;
let nextChipTransferId = 1;
let pendingSavedGameSnapshot = null;
let currentFlowState = { type: "setup" };
let currentGameSaveEligible = false;
let currentTournamentId = null;
let currentTournamentResultSaved = false;
let playerProfile = null;

let totalHands = 0;
let hadHumansAtStart = false;

/* --------------------------------------------------------------------------------------------------
Game Constants And Game State
---------------------------------------------------------------------------------------------------*/

const WINNER_REACTION_EMOJIS = {
	reveal: ["😉", "😜", "🤭"],
	uncontested: ["😎", "😏", "😌"],
	split: ["🤝"],
	lucky: ["🥹", "😆", "😮‍💨"],
	comeback: ["💪", "😅"],
	monsterHand: ["🤩", "🥳"],
	strongHand: ["😁", "😄", "😬"],
	bigPot: ["🤑"],
	fallback: ["🙂", "😊"],
};
const BOT_NAMES = [
	"Harry",
	"Bryan",
	"Nathan",
	"David",
	"Warren",
	"Kaitie",
	"Abhi",
	"Prasun",
];
const WINNER_REACTION_MONSTER_HANDS = new Set([
	"Full House",
	"Four of a Kind",
	"Straight Flush",
]);
const WINNER_REACTION_STRONG_HANDS = new Set(["Straight", "Flush"]);
const WINNER_REACTION_LUCKY_MIN_GAP = 15;
const CARD_SUIT_SYMBOLS = {
	C: "♣",
	D: "♦",
	H: "♥",
	S: "♠",
};

const gameState = {
	currentPhaseIndex: 0,
	currentBet: 0,
	pot: 0,
	activeSeatIndex: null,
	handId: 0,
	nextDecisionId: 1,
	blindLevel: 0,
	gameStarted: false,
	gameFinished: false,
	openCardsMode: false,
	spectatorMode: false,
	raisesThisRound: 0,
	handInProgress: false,
	deck: INITIAL_DECK.slice(),
	cardGraveyard: [],
	communityCards: [],
	players: [],
	allPlayers: [],
	chipTransfer: null,
	smallBlind: INITIAL_SMALL_BLIND,
	bigBlind: INITIAL_BIG_BLIND,
	lastRaise: INITIAL_BIG_BLIND,
	handContext: createHandContextState(),
};

gameState.toJSON = function () {
	return {
		currentPhaseIndex: this.currentPhaseIndex,
		currentBet: this.currentBet,
		pot: this.pot,
		lastRaise: this.lastRaise,
		smallBlind: this.smallBlind,
		bigBlind: this.bigBlind,
		raisesThisRound: this.raisesThisRound,
		blindLevel: this.blindLevel,
		handContext: this.handContext ? { ...this.handContext } : null,
		communityCards: this.communityCards.slice(),
		players: this.players,
		timestamp: Date.now(),
	};
};

/* --------------------------------------------------------------------------------------------------
Saved Game Persistence
---------------------------------------------------------------------------------------------------*/

function getLocalStorage() {
	try {
		return globalThis.localStorage ?? null;
	} catch (error) {
		console.warn("saved game storage unavailable", error);
		return null;
	}
}

function clonePlainValue(value, fallback = null) {
	if (value === undefined) {
		return fallback;
	}
	try {
		return JSON.parse(JSON.stringify(value));
	} catch (error) {
		console.warn("saved game clone failed", error);
		return fallback;
	}
}

function normalizeNumber(value, fallback) {
	return Number.isFinite(value) ? value : fallback;
}

function saveCompletedSoloTournament() {
	if (
		SPEED_MODE || !currentGameSaveEligible || currentTournamentResultSaved ||
		!currentTournamentId || gameState.handInProgress
	) {
		return;
	}
	const player = gameState.allPlayers.find((currentPlayer) => !currentPlayer.isBot);
	const placement = getPlayerTournamentPlacement(gameState.players, player);
	if (placement === null) {
		return;
	}
	const storage = getLocalStorage();
	if (!storage) {
		return;
	}
	currentTournamentResultSaved = savePlayerProfileResult(storage, {
		id: currentTournamentId,
		finishedAt: Date.now(),
		participantCount: gameState.allPlayers.length,
		placement,
		stats: createStatsSnapshot(player.stats),
	});
	if (currentTournamentResultSaved) {
		playerProfile = readPlayerProfile(storage);
		syncLogUi();
		if (!profileOverlay.classList.contains("hidden")) {
			renderPlayerProfile(profileElements, playerProfile);
		}
	}
}

function createBotLineSnapshot(botLine = {}) {
	return {
		preflopAggressor: botLine.preflopAggressor === true,
		cbetIntent: botLine.cbetIntent ?? null,
		barrelIntent: botLine.barrelIntent ?? null,
		cbetMade: botLine.cbetMade === true,
		barrelMade: botLine.barrelMade === true,
		nonValueAggressionMade: botLine.nonValueAggressionMade === true,
		checkRaiseIntent: clonePlainValue(botLine.checkRaiseIntent, null),
		passiveValueCheckIntent: clonePlainValue(
			botLine.passiveValueCheckIntent,
			null,
		),
	};
}

function createPlayerSnapshot(player) {
	return {
		name: player.name,
		isBot: player.isBot === true,
		seatSlot: player.seatSlot,
		winnerReactionEmoji: player.winnerReactionEmoji || "",
		winnerReactionUntil: normalizeNumber(player.winnerReactionUntil, 0),
		isWinner: player.isWinner === true,
		actionState: player.actionState ? { ...player.actionState } : null,
		winProbability: typeof player.winProbability === "number"
			? player.winProbability
			: null,
		lastNonFinalWinProbability:
			typeof player.lastNonFinalWinProbability === "number"
				? player.lastNonFinalWinProbability
				: null,
		seatIndex: player.seatIndex,
		holeCards: Array.isArray(player.holeCards)
			? player.holeCards.slice(0, 2)
			: [null, null],
		visibleHoleCards: Array.isArray(player.visibleHoleCards)
			? player.visibleHoleCards.slice(0, 2)
			: [false, false],
		dealer: player.dealer === true,
		smallBlind: player.smallBlind === true,
		bigBlind: player.bigBlind === true,
		folded: player.folded === true,
		chips: normalizeNumber(player.chips, 0),
		allIn: player.allIn === true,
		totalBet: normalizeNumber(player.totalBet, 0),
		roundBet: normalizeNumber(player.roundBet, 0),
		stats: createStatsSnapshot(player.stats),
		readHistory: player.readHistory ? createStatsSnapshot(player.readHistory) : null,
		botLine: createBotLineSnapshot(player.botLine),
		spotState: {
			...createPlayerSpotState(),
			...clonePlainValue(player.spotState, {}),
		},
	};
}

function createGameStateSnapshot() {
	return {
		currentPhaseIndex: gameState.currentPhaseIndex,
		currentBet: gameState.currentBet,
		pot: gameState.pot,
		activeSeatIndex: gameState.activeSeatIndex,
		handId: gameState.handId,
		nextDecisionId: gameState.nextDecisionId,
		blindLevel: gameState.blindLevel,
		gameStarted: gameState.gameStarted,
		gameFinished: gameState.gameFinished,
		openCardsMode: gameState.openCardsMode,
		spectatorMode: gameState.spectatorMode,
		raisesThisRound: gameState.raisesThisRound,
		handInProgress: gameState.handInProgress,
		deck: gameState.deck.slice(),
		cardGraveyard: gameState.cardGraveyard.slice(),
		communityCards: gameState.communityCards.slice(),
		activeSeatIndexes: gameState.players.map((player) => player.seatIndex),
		players: gameState.players.map(createPlayerSnapshot),
		allPlayers: gameState.allPlayers.map(createPlayerSnapshot),
		chipTransfer: clonePlainValue(gameState.chipTransfer, null),
		smallBlind: gameState.smallBlind,
		bigBlind: gameState.bigBlind,
		lastRaise: gameState.lastRaise,
		handContext: clonePlainValue(gameState.handContext, createHandContextState()),
	};
}

function getLogEntriesSnapshot() {
	if (!logList) {
		return [];
	}
	return Array.from(logList.children).map((entry) => entry.textContent || "");
}

function hasExactlyOneHumanPlayer(players = []) {
	return Array.isArray(players) &&
		players.filter((player) => player?.isBot !== true).length === 1;
}

function createSavedGameSnapshot() {
	return {
		schemaVersion: SAVED_GAME_SCHEMA_VERSION,
		savedAt: Date.now(),
		appVersion: APP_VERSION,
		runtimeState: {
			totalHands,
			hadHumansAtStart,
			currentGameSaveEligible,
			currentTournamentId,
			currentTournamentResultSaved,
			summaryButtonsVisible,
			handFastForwardActive,
			autoplayToGameEnd,
			nextChipTransferId,
			notifications: notifArr.slice(),
			logEntries: getLogEntriesSnapshot(),
		},
		flowState: clonePlainValue(currentFlowState, { type: "unknown" }),
		gameState: createGameStateSnapshot(),
	};
}

function shouldSaveCurrentGame() {
	return !SPEED_MODE &&
		currentGameSaveEligible === true &&
		gameState.gameStarted === true &&
		gameState.gameFinished !== true &&
		hasExactlyOneHumanPlayer(gameState.players);
}

function shouldRemoveCurrentGameSave() {
	return currentGameSaveEligible === true &&
		gameState.gameStarted === true &&
		(
			gameState.gameFinished === true ||
			!hasExactlyOneHumanPlayer(gameState.players)
		);
}

function removeSavedGameSnapshot() {
	const storage = getLocalStorage();
	if (!storage) {
		return;
	}
	try {
		storage.removeItem(SAVED_GAME_STORAGE_KEY);
	} catch (error) {
		console.warn("saved game remove failed", error);
	}
}

function saveCurrentGameSnapshot() {
	if (!shouldSaveCurrentGame()) {
		if (shouldRemoveCurrentGameSave()) {
			removeSavedGameSnapshot();
		}
		return;
	}

	const storage = getLocalStorage();
	if (!storage) {
		return;
	}

	try {
		storage.setItem(
			SAVED_GAME_STORAGE_KEY,
			JSON.stringify(createSavedGameSnapshot()),
		);
	} catch (error) {
		console.warn("saved game write failed", error);
	}
}

function isValidSavedGameSnapshot(snapshot) {
	return snapshot?.schemaVersion === SAVED_GAME_SCHEMA_VERSION &&
		snapshot?.gameState?.gameStarted === true &&
		snapshot?.gameState?.gameFinished !== true &&
		Array.isArray(snapshot.gameState.allPlayers) &&
		Array.isArray(snapshot.gameState.players) &&
		hasExactlyOneHumanPlayer(snapshot.gameState.players) &&
		snapshot.flowState &&
		typeof snapshot.flowState.type === "string";
}

function readSavedGameSnapshot() {
	if (SPEED_MODE) {
		return null;
	}

	const storage = getLocalStorage();
	if (!storage) {
		return null;
	}

	try {
		const rawSnapshot = storage.getItem(SAVED_GAME_STORAGE_KEY);
		if (!rawSnapshot) {
			return null;
		}
		const snapshot = JSON.parse(rawSnapshot);
		if (isValidSavedGameSnapshot(snapshot)) {
			return snapshot;
		}
		storage.removeItem(SAVED_GAME_STORAGE_KEY);
	} catch (error) {
		console.warn("saved game read failed", error);
		removeSavedGameSnapshot();
	}
	return null;
}

function setCurrentFlowState(flowState) {
	currentFlowState = clonePlainValue(flowState, { type: "unknown" });
}

function createActiveTurnFlowState(player, cycles, progressState) {
	return {
		type: "active-turn",
		phaseIndex: gameState.currentPhaseIndex,
		seatIndex: player.seatIndex,
		cycles,
		progressState: {
			nextIndex: progressState.nextIndex,
			cycles: progressState.cycles,
		},
	};
}

function normalizeSavedProgressState(progressState) {
	if (
		!progressState ||
		!Number.isFinite(progressState.nextIndex) ||
		!Number.isFinite(progressState.cycles)
	) {
		return null;
	}
	return {
		nextIndex: progressState.nextIndex,
		cycles: progressState.cycles,
	};
}

function normalizeSavedPlayer(player) {
	return {
		name: typeof player?.name === "string" ? player.name : "Player",
		isBot: player?.isBot === true,
		seatSlot: normalizeNumber(player?.seatSlot, normalizeNumber(player?.seatIndex, 0)),
		winnerReactionEmoji: typeof player?.winnerReactionEmoji === "string"
			? player.winnerReactionEmoji
			: "",
		winnerReactionUntil: normalizeNumber(player?.winnerReactionUntil, 0),
		isWinner: player?.isWinner === true,
		actionState: player?.actionState ? { ...player.actionState } : null,
		winProbability: typeof player?.winProbability === "number"
			? player.winProbability
			: null,
		lastNonFinalWinProbability:
			typeof player?.lastNonFinalWinProbability === "number"
				? player.lastNonFinalWinProbability
				: null,
		seatIndex: normalizeNumber(player?.seatIndex, 0),
		holeCards: Array.isArray(player?.holeCards)
			? player.holeCards.slice(0, 2)
			: [null, null],
		visibleHoleCards: Array.isArray(player?.visibleHoleCards)
			? player.visibleHoleCards.slice(0, 2)
			: [false, false],
		dealer: player?.dealer === true,
		smallBlind: player?.smallBlind === true,
		bigBlind: player?.bigBlind === true,
		folded: player?.folded === true,
		chips: normalizeNumber(player?.chips, 0),
		allIn: player?.allIn === true,
		totalBet: normalizeNumber(player?.totalBet, 0),
		roundBet: normalizeNumber(player?.roundBet, 0),
		stats: createStatsSnapshot(player?.stats),
		readHistory: player?.readHistory ? createStatsSnapshot(player.readHistory) : null,
		botLine: createBotLineSnapshot(player?.botLine),
		spotState: {
			...createPlayerSpotState(),
			...clonePlainValue(player?.spotState, {}),
		},
	};
}

function restoreRuntimeState(runtimeState = {}) {
	totalHands = normalizeNumber(runtimeState.totalHands, 0);
	hadHumansAtStart = runtimeState.hadHumansAtStart === true;
	currentGameSaveEligible = runtimeState.currentGameSaveEligible === true;
	currentTournamentId = typeof runtimeState.currentTournamentId === "string"
		? runtimeState.currentTournamentId
		: null;
	currentTournamentResultSaved = runtimeState.currentTournamentResultSaved === true;
	handFastForwardActive = runtimeState.handFastForwardActive === true;
	autoplayToGameEnd = runtimeState.autoplayToGameEnd === true;
	nextChipTransferId = normalizeNumber(runtimeState.nextChipTransferId, 1);

	notifArr.splice(
		0,
		notifArr.length,
		...(Array.isArray(runtimeState.notifications)
			? runtimeState.notifications.slice(0, MAX_ITEMS)
			: []),
	);
	if (logList) {
		logList.replaceChildren();
		const logEntries = Array.isArray(runtimeState.logEntries)
			? runtimeState.logEntries
			: notifArr;
		logEntries.forEach((message) => {
			const logEntry = document.createElement("div");
			logEntry.textContent = message;
			logList.appendChild(logEntry);
		});
	}

	renderNotificationBar(notification, notifArr.slice(0, 1));
	setSummaryButtonsVisible(runtimeState.summaryButtonsVisible === true);
}

function restoreGameState(savedGameState) {
	const allPlayers = savedGameState.allPlayers.map(normalizeSavedPlayer);
	const playerBySeatIndex = new Map(
		allPlayers.map((player) => [player.seatIndex, player]),
	);
	const activeSeatIndexes = Array.isArray(savedGameState.activeSeatIndexes)
		? savedGameState.activeSeatIndexes
		: savedGameState.players.map((player) => player.seatIndex);
	const activePlayers = activeSeatIndexes
		.map((seatIndex) => playerBySeatIndex.get(seatIndex))
		.filter((player) => player !== undefined);

	Object.assign(gameState, {
		currentPhaseIndex: normalizeNumber(savedGameState.currentPhaseIndex, 0),
		currentBet: normalizeNumber(savedGameState.currentBet, 0),
		pot: normalizeNumber(savedGameState.pot, 0),
		activeSeatIndex: savedGameState.activeSeatIndex ?? null,
		handId: normalizeNumber(savedGameState.handId, 0),
		nextDecisionId: normalizeNumber(savedGameState.nextDecisionId, 1),
		blindLevel: normalizeNumber(savedGameState.blindLevel, 0),
		gameStarted: savedGameState.gameStarted === true,
		gameFinished: savedGameState.gameFinished === true,
		openCardsMode: savedGameState.openCardsMode === true,
		spectatorMode: savedGameState.spectatorMode === true,
		raisesThisRound: normalizeNumber(savedGameState.raisesThisRound, 0),
		handInProgress: savedGameState.handInProgress === true,
		deck: Array.isArray(savedGameState.deck)
			? savedGameState.deck.slice()
			: INITIAL_DECK.slice(),
		cardGraveyard: Array.isArray(savedGameState.cardGraveyard)
			? savedGameState.cardGraveyard.slice()
			: [],
		communityCards: Array.isArray(savedGameState.communityCards)
			? savedGameState.communityCards.slice()
			: [],
		players: activePlayers,
		allPlayers,
		chipTransfer: clonePlainValue(savedGameState.chipTransfer, null),
		smallBlind: normalizeNumber(savedGameState.smallBlind, INITIAL_SMALL_BLIND),
		bigBlind: normalizeNumber(savedGameState.bigBlind, INITIAL_BIG_BLIND),
		lastRaise: normalizeNumber(savedGameState.lastRaise, INITIAL_BIG_BLIND),
		handContext: {
			...createHandContextState(),
			...clonePlainValue(savedGameState.handContext, {}),
		},
	});
}

function resetRuntimeBeforeRestore() {
	if (runoutPhaseTimer) {
		clearTimeout(runoutPhaseTimer);
		runoutPhaseTimer = null;
	}
	clearNewRoundCountdown({ notify: false });
	clearChipTransferFinishTimer();
	clearChipTransferAnimation(tableRenderTarget);
	humanTurnController.hide();
}

function renderRestoredGameState() {
	seatRefs.forEach((seatRef) => {
		clearRenderedSeat(seatRef);
		seatRef.playerSeatIndex = null;
		seatRef.clearActionLabelState = null;
		seatRef.clearWinnerReactionState = null;
		renderSeatSetupState(seatRef, {
			visible: false,
			isBot: false,
			nameEditable: false,
			controlsVisible: false,
		});
	});

	gameState.players.forEach((player) => {
		bindSeatRefPlayer(player);
		renderSeatSetupState(getSeatRef(player), {
			visible: true,
			isBot: player.isBot,
			nameEditable: false,
			controlsVisible: false,
		});
		renderPlayerSeat(player);
	});

	positionUserSeat();
	renderPot();
	renderBlinds();
	renderTableCommunityCards(communityCardSlots, gameState.communityCards);
	renderPlayerChipStacks();
	updateFastForwardButton();
	renderStatsOverlay();
	syncLogUi();
	instructionsButton.classList.add("hidden");
	startButton.classList.toggle("hidden", gameState.handInProgress === true);
	if (!gameState.handInProgress) {
		setStartButtonLabel("New Round");
	}
}

function resumeRestoredFlow(flowState = {}) {
	setCurrentFlowState(flowState);
	if (flowState.type === "chip-transfer") {
		gameState.chipTransfer = null;
		clearChipTransferAnimation(tableRenderTarget);
		finishHandAfterShowdown();
		return;
	}
	if (flowState.type === "runout") {
		setPhase();
		return;
	}
	if (flowState.type === "active-turn" && gameState.handInProgress) {
		startButton.classList.add("hidden");
		startBettingRound({
			resetRound: false,
			progressState: normalizeSavedProgressState(flowState.progressState),
			resumeTurn: {
				seatIndex: flowState.seatIndex,
				cycles: normalizeNumber(flowState.cycles, 0),
			},
		});
		return;
	}
	if (gameState.handInProgress) {
		startButton.classList.add("hidden");
		startBettingRound({ resetRound: false });
		return;
	}

	setCurrentFlowState({ type: "between-hands" });
	setSummaryButtonsVisible(true);
	setStartButtonLabel("New Round");
	startButton.classList.remove("hidden");
	startNewRoundCountdown();
	saveCurrentGameSnapshot();
}

function restoreSavedGame(snapshot) {
	resetRuntimeBeforeRestore();
	restoreRuntimeState(snapshot.runtimeState);
	restoreGameState(snapshot.gameState);
	currentGameSaveEligible = hasExactlyOneHumanPlayer(gameState.players);
	if (currentGameSaveEligible && !currentTournamentId) {
		currentTournamentId = crypto.randomUUID();
	}
	if (currentGameSaveEligible) {
		const savedHuman = snapshot.gameState.allPlayers.find((player) => !player.isBot);
		if (!Object.hasOwn(savedHuman, "readHistory")) {
			const human = gameState.allPlayers.find((player) => !player.isBot);
			human.readHistory = playerProfile ? getPlayerReadHistory(playerProfile, currentTournamentId) : null;
		}
	}
	saveCompletedSoloTournament();
	renderRestoredGameState();
	syncRuntimePlayback();
	resumeRestoredFlow(snapshot.flowState);
}

function openResumeGameOverlay(snapshot) {
	if (!resumeGameOverlay) {
		return;
	}
	pendingSavedGameSnapshot = snapshot;
	openOverlay("resume");
}

function closeResumeGameOverlay() {
	pendingSavedGameSnapshot = null;
	if (!resumeGameOverlay) {
		return;
	}
	resumeGameOverlay.classList.add("hidden");
	syncOverlayBackdrop();
}

function continueSavedGame() {
	const snapshot = pendingSavedGameSnapshot;
	if (!snapshot) {
		return;
	}
	removeSavedGameSnapshot();
	closeResumeGameOverlay();
	restoreSavedGame(snapshot);
	saveCurrentGameSnapshot();
}

function discardSavedGame() {
	const snapshot = pendingSavedGameSnapshot;
	removeSavedGameSnapshot();
	closeResumeGameOverlay();
	if (!snapshot) {
		return;
	}
	showToast("New game started", "Undo", () => {
		restoreSavedGame(snapshot);
		saveCurrentGameSnapshot();
	});
}

function handlePageLifecycleSave() {
	saveCurrentGameSnapshot();
}

/* --------------------------------------------------------------------------------------------------
Low-Level Utilities And Formatting Helpers
---------------------------------------------------------------------------------------------------*/

function logHistory(msg) {
	if (HISTORY_LOG) console.log(msg);
}

function logFlow(msg, data) {
	if (DEBUG_FLOW) {
		const ts = new Date().toISOString().slice(11, 23);
		if (data !== undefined) {
			console.log("%c" + ts, "color:#888", msg, data);
		} else {
			console.log("%c" + ts, "color:#888", msg);
		}
	}
}

function logSpeedmodeEvent(type, payload) {
	if (!SPEED_MODE) {
		return;
	}
	console.log("speedmode_event", { type, ...payload });
}

function clearBotCheckRaiseIntent(player, reason) {
	const intent = player.botLine?.checkRaiseIntent;
	if (!intent) {
		return;
	}

	logSpeedmodeEvent("bot_check_raise_intent_clear", {
		handId: gameState.handId ?? 0,
		player: player.name,
		seatIndex: player.seatIndex,
		reason,
		street: intent.street,
		edge: intent.edge,
		rawHandRank: intent.rawHandRank,
		rawHand: intent.rawHand,
		textureRisk: intent.textureRisk,
		structureTag: intent.structureTag,
		plannedAmount: intent.plannedAmount,
	});
	player.botLine.checkRaiseIntent = null;
}

function clearBotCheckRaiseIntents(reason) {
	gameState.players.forEach((player) =>
		clearBotCheckRaiseIntent(player, reason)
	);
}

function clearBotPassiveValueCheckIntent(player, reason) {
	const intent = player.botLine?.passiveValueCheckIntent;
	if (!intent) {
		return;
	}

	logSpeedmodeEvent("bot_passive_value_check_intent_clear", {
		handId: gameState.handId ?? 0,
		player: player.name,
		seatIndex: player.seatIndex,
		reason,
		street: intent.street,
		edge: intent.edge,
		rawHandRank: intent.rawHandRank,
		rawHand: intent.rawHand,
		textureRisk: intent.textureRisk,
		structureTag: intent.structureTag,
		plannedAmount: intent.plannedAmount,
	});
	player.botLine.passiveValueCheckIntent = null;
}

function clearBotPassiveValueCheckIntents(reason) {
	gameState.players.forEach((player) =>
		clearBotPassiveValueCheckIntent(player, reason)
	);
}

function buildSpeedmodeHandStartPlayers(players) {
	return players.map((player) => ({
		name: player.name,
		seatIndex: player.seatIndex,
		chipsStart: player.chips,
	}));
}

function buildSpeedmodeTotalBetByPlayer(contributors) {
	return contributors.reduce((totals, player) => {
		totals[player.name] = player.totalBet;
		return totals;
	}, {});
}

function buildSpeedmodeTotalBetBySeatIndex(contributors) {
	return contributors.reduce((totals, player) => {
		totals[player.seatIndex] = player.totalBet;
		return totals;
	}, {});
}

function buildSpeedmodePayoutByPlayer(totalPayoutByPlayer) {
	const payouts = {};
	for (const [player, amount] of totalPayoutByPlayer.entries()) {
		payouts[player.name] = amount;
	}
	return payouts;
}

function buildSpeedmodePayoutBySeatIndex(totalPayoutByPlayer) {
	const payouts = {};
	for (const [player, amount] of totalPayoutByPlayer.entries()) {
		payouts[player.seatIndex] = amount;
	}
	return payouts;
}

function formatPercent(numerator, denominator) {
	if (denominator === 0) {
		return "-";
	}
	return `${Math.round((numerator / denominator) * 100)}%`;
}

function getRandomItem(items) {
	return items[Math.floor(Math.random() * items.length)];
}

/* --------------------------------------------------------------------------------------------------
Seat And Player Binding Helpers
---------------------------------------------------------------------------------------------------*/

function getSeatRef(target) {
	if (typeof target === "number") {
		return seatRefs[target] ?? null;
	}
	if (!target) {
		return null;
	}
	if (target.seatEl) {
		return target;
	}
	if (typeof target.seatSlot === "number") {
		return seatRefs[target.seatSlot] ?? null;
	}
	return null;
}

function setPlayerActionState(player, actionName, labelUntil) {
	if (!player || !actionName || !Number.isFinite(labelUntil)) {
		clearPlayerActionState(player);
		return;
	}
	player.actionState = {
		name: actionName,
		labelUntil,
	};
}

function clearPlayerActionState(player) {
	if (!player) {
		return;
	}
	player.actionState = null;
}

function clearPlayerWinnerReactionState(player) {
	player.winnerReactionEmoji = "";
	player.winnerReactionUntil = 0;
}

function bindSeatRefPlayer(player) {
	const seatRef = getSeatRef(player);
	if (!seatRef) {
		return;
	}
	seatRef.playerSeatIndex = player.seatIndex;
	seatRef.clearActionLabelState = () => clearPlayerActionState(player);
	seatRef.clearWinnerReactionState = () =>
		clearPlayerWinnerReactionState(player);
}

function buildPlayerSeatState(
	player,
	communityCards = getCommunityCardCodes(),
) {
	const publicPlayerView = buildPublicPlayerView(
		player,
		communityCards,
		gameState,
	);
	const winProbabilityLabel = publicPlayerView.showWinProbability &&
			typeof publicPlayerView.winProbability === "number"
		? `${Math.round(publicPlayerView.winProbability)}%`
		: "";

	return {
		name: publicPlayerView.name,
		chips: publicPlayerView.chips,
		roundBet: publicPlayerView.roundBet,
		visibleCardCodes: publicPlayerView.publicHoleCards,
		dealer: publicPlayerView.dealer,
		smallBlind: publicPlayerView.smallBlind,
		bigBlind: publicPlayerView.bigBlind,
		folded: publicPlayerView.folded,
		allIn: publicPlayerView.allIn,
		active: gameState.activeSeatIndex === player.seatIndex,
		winner: publicPlayerView.winner,
		handStrengthLabel: publicPlayerView.handStrengthLabel,
		winProbabilityLabel,
		actionState: publicPlayerView.actionState,
		winnerReaction: publicPlayerView.winnerReaction,
	};
}

function renderPlayerSeat(player, communityCards = getCommunityCardCodes()) {
	const seatRef = getSeatRef(player);
	if (!seatRef) {
		return;
	}
	renderHostSeat(seatRef, buildPlayerSeatState(player, communityCards));
}

function renderPlayerResolvedAction(player) {
	const seatRef = getSeatRef(player);
	if (!seatRef) {
		return;
	}
	renderSeatResolvedAction(seatRef, {
		playerName: player.name,
		actionName: player.actionState?.name,
		labelUntil: player.actionState?.labelUntil,
		isFolded: player.folded,
	});
}

function getPlayerSeatRenderData(playerList = gameState.players) {
	return playerList
		.map((player) => {
			const seatRef = getSeatRef(player);
			if (!seatRef) {
				return null;
			}
			return {
				seatIndex: player.seatIndex,
				chips: player.chips,
				totalEl: seatRef.totalEl,
				stackChipEls: seatRef.stackChipEls,
			};
		})
		.filter((playerView) => playerView !== null);
}

function renderPlayerChipStacks(playerList = gameState.players) {
	renderChipStacks(getPlayerSeatRenderData(playerList));
}

function renderPlayerTotal(player) {
	renderPlayerSeat(player);
}

function resetPlayerRoundBet(player) {
	player.roundBet = 0;
	renderPlayerSeat(player);
}

function clearPlayerActionLabel(player) {
	clearPlayerActionState(player);
	renderPlayerResolvedAction(player);
}

function applyPlayerPatches(playerPatches) {
	playerPatches.forEach(({ player, patch }) => {
		Object.assign(player, patch);
	});
}

function applyGameStatePatch(gameStatePatch) {
	Object.assign(gameState, gameStatePatch);
}

function applyHandContextPatch(handContextPatch) {
	if (!handContextPatch) {
		return;
	}
	if (!gameState.handContext) {
		gameState.handContext = createHandContextState();
	}
	Object.assign(gameState.handContext, handContextPatch);
}

function clearPlayerWinnerReaction(player) {
	clearPlayerWinnerReactionState(player);
	renderPlayerSeat(player);
}

function showPlayerWinnerReaction(player, emoji, visibleUntil) {
	player.winnerReactionEmoji = emoji;
	player.winnerReactionUntil = visibleUntil;
	renderPlayerSeat(player);
}

/* --------------------------------------------------------------------------------------------------
Render And Overlay Helpers
---------------------------------------------------------------------------------------------------*/

function renderPot() {
	potEl.textContent = gameState.pot;
}

function renderBlinds() {
	if (tableBlinds) {
		tableBlinds.textContent = `${gameState.smallBlind}/${gameState.bigBlind}`;
	}
}

function setCommunityCards(cardCodes) {
	gameState.communityCards = cardCodes.slice();
	renderTableCommunityCards(communityCardSlots, gameState.communityCards);
}

function setPlayerVisibleHoleCards(player, visibleHoleCards) {
	player.visibleHoleCards = visibleHoleCards.slice();
	renderPlayerHoleCards(player);
}

function renderPlayerHoleCards(player) {
	renderPlayerSeat(player);
}

function getStatsPlayers() {
	return gameState.allPlayers.slice().sort((a, b) => {
		if (b.chips !== a.chips) {
			return b.chips - a.chips;
		}
		return a.seatIndex - b.seatIndex;
	});
}

function createStatsCell(tagName, value) {
	const cell = document.createElement(tagName);
	cell.textContent = `${value}`;
	return cell;
}

function renderStatsOverlay() {
	if (!statsTableBody) {
		return;
	}

	statsTableBody.replaceChildren();
	getStatsPlayers().forEach((player) => {
		const row = document.createElement("tr");
		row.appendChild(createStatsCell("th", player.name));
		row.appendChild(createStatsCell("td", player.chips));
		row.appendChild(createStatsCell("td", player.stats.hands));
		row.appendChild(createStatsCell("td", player.stats.handsWon));
		row.appendChild(
			createStatsCell(
				"td",
				formatPercent(player.stats.handsWon, player.stats.hands),
			),
		);
		row.appendChild(createStatsCell("td", player.stats.showdowns));
		row.appendChild(createStatsCell("td", player.stats.showdownsWon));
		row.appendChild(
			createStatsCell(
				"td",
				formatPercent(
					player.stats.showdownsWon,
					player.stats.showdowns,
				),
			),
		);
		row.appendChild(createStatsCell("td", player.stats.folds));
		row.appendChild(createStatsCell("td", player.stats.foldsPreflop));
		row.appendChild(createStatsCell("td", player.stats.foldsPostflop));
		row.appendChild(createStatsCell("td", player.stats.allins));
		statsTableBody.appendChild(row);
	});
}

function renderVersionOverlay() {
	if (!versionList) {
		return;
	}

	versionList.replaceChildren();
	VERSION_LOG.forEach((entry) => {
		const versionEntry = document.createElement("article");
		versionEntry.className = "version-entry";

		const heading = document.createElement("div");
		heading.className = "version-entry-heading";

		const versionLabel = document.createElement("h3");
		versionLabel.className = "version-entry-version";
		versionLabel.textContent = `v${entry.version}`;
		heading.appendChild(versionLabel);

		const title = document.createElement("p");
		title.className = "version-entry-title";
		title.textContent = entry.title;
		heading.appendChild(title);

		const meta = document.createElement("span");
		meta.className = "version-entry-meta";
		meta.textContent = entry.date;
		heading.appendChild(meta);

		if (entry.credit) {
			const credit = document.createElement("span");
			credit.className = "version-entry-credit";
			credit.textContent = `Contributed by @${entry.credit.name}`;
			heading.appendChild(credit);
		}

		const notes = document.createElement("ul");
		notes.className = "version-entry-notes";
		entry.notes.forEach((note) => {
			const noteItem = document.createElement("li");
			noteItem.textContent = note;
			notes.appendChild(noteItem);
		});

		versionEntry.appendChild(heading);
		versionEntry.appendChild(notes);
		versionList.appendChild(versionEntry);
	});
}

function runWithViewTransition(update) {
	if (typeof document.startViewTransition === "function") {
		document.startViewTransition(update);
		return;
	}
	update();
}

function showToast(message, actionLabel = "", action = null) {
	if (!toastRegion) {
		return;
	}
	const toast = document.createElement("div");
	toast.className = "toast";
	const text = document.createElement("span");
	text.textContent = message;
	toast.appendChild(text);
	if (actionLabel && action) {
		const button = document.createElement("button");
		button.type = "button";
		button.textContent = actionLabel;
		button.addEventListener("click", () => {
			action();
			toast.remove();
		}, false);
		toast.appendChild(button);
	}
	toastRegion.appendChild(toast);
	globalThis.setTimeout(() => toast.remove(), 6000);
}

function syncOverlayBackdrop() {
	const isOverlayOpen = Object.values(overlays).some(({ el }) =>
		el && !el.classList.contains("hidden")
	);
	overlayBackdrop.classList.toggle("hidden", !isOverlayOpen);
}

function isBlockingOverlayOpen() {
	return Object.values(overlays).some((overlay) =>
		overlay.blocking === true &&
		overlay.el &&
		!overlay.el.classList.contains("hidden")
	);
}

function openOverlay(name) {
	const overlay = overlays[name];
	if (!overlay) {
		return;
	}
	if (overlay.canOpen && !overlay.canOpen()) {
		return;
	}
	runWithViewTransition(() => {
		Object.entries(overlays).forEach(([key, entry]) => {
			entry.el?.classList.toggle("hidden", key !== name);
		});
		overlay.beforeOpen?.();
		syncOverlayBackdrop();
	});
	if (overlay.blocking !== true) {
		globalThis.history.pushState({ overlay: name }, "");
	}
}

function closeOverlay(name) {
	const overlay = overlays[name];
	if (!overlay || overlay.blocking === true) {
		return;
	}
	runWithViewTransition(() => {
		overlay.el.classList.add("hidden");
		syncOverlayBackdrop();
	});
	if (globalThis.history.state?.overlay === name) {
		globalThis.history.back();
	}
}

function shouldPauseForProfile() {
	return !profileOverlay.classList.contains("hidden") && getHumansWithChipsCount() > 0 &&
		gameState.players.filter((player) => player.chips > 0).length > 1;
}

function closeAllOverlays({ keepProfile = false } = {}) {
	Object.values(overlays).forEach(({ el, blocking }) => {
		if (blocking !== true && (!keepProfile || el !== profileOverlay)) {
			el?.classList.add("hidden");
		}
	});
	syncOverlayBackdrop();
}

function getCommandItems() {
	return [
		{ label: "Start or new round", hint: "Enter", action: () => startButton.click() },
		{ label: "Fold", hint: "F", action: () => foldButton.click() },
		{ label: "Check or call", hint: "C", action: () => actionButton.click() },
		{ label: "Instructions", hint: "I", action: () => openOverlay("instructions") },
		{ label: "Stats", hint: "S", action: () => openOverlay("stats") },
		{ label: "Profile", hint: "P", action: () => openOverlay("profile") },
		{ label: "Hand log", hint: "L", action: () => openOverlay("log") },
		{ label: "Version history", hint: "V", action: () => openOverlay("version") },
		{ label: "Toggle sound", hint: "M", action: () => soundButton.click() },
	];
}

function renderCommandMenu(filter = "") {
	if (!commandMenuList) {
		return;
	}
	const query = filter.trim().toLowerCase();
	const items = getCommandItems().filter((item) =>
		item.label.toLowerCase().includes(query)
	);
	commandMenuList.replaceChildren();
	items.forEach((item) => {
		const button = document.createElement("button");
		button.type = "button";
		button.className = "command-menu-item";
		const label = document.createElement("span");
		label.textContent = item.label;
		const hint = document.createElement("kbd");
		hint.textContent = item.hint;
		button.append(label, hint);
		button.addEventListener("click", () => {
			closeCommandMenu();
			item.action();
		}, false);
		commandMenuList.appendChild(button);
	});
}

function openCommandMenu() {
	if (!commandMenu) {
		return;
	}
	commandMenuInput.value = "";
	renderCommandMenu();
	commandMenu.classList.remove("hidden");
	commandMenuInput.focus();
}

function closeCommandMenu() {
	commandMenu?.classList.add("hidden");
}

function syncLogUi() {
	const hasLogHistory = !!logList && logList.childElementCount > 0;
	const showSummaryButtons = !SPEED_MODE && summaryButtonsVisible;

	statsButton.classList.toggle("hidden", !showSummaryButtons);
	const showProfile = showSummaryButtons && playerProfile?.totals.tournaments > 0 &&
		gameState.allPlayers.some((player) => !player.isBot);
	profileButton.classList.toggle("hidden", !showProfile);
	logButton.classList.toggle("hidden", !showSummaryButtons || !hasLogHistory);
}

function setSummaryButtonsVisible(isVisible) {
	summaryButtonsVisible = isVisible;
	syncLogUi();
}

function setStartButtonLabel(text) {
	if (startButtonLabel) {
		startButtonLabel.textContent = text;
		startButtonLabel.classList.remove("hidden");
		return;
	}
	startButton.textContent = text;
}

function showNewRoundCountdown(seconds) {
	if (!newRoundCountdown || !newRoundCountdownValue) {
		setStartButtonLabel(`New Round in ${seconds}`);
		return;
	}
	newRoundCountdownValue.textContent = String(seconds);
	newRoundCountdown.classList.remove("hidden");
}

function clearNewRoundCountdown({ notify } = { notify: false }) {
	const wasActive = newRoundCountdownTimer !== null ||
		newRoundCountdownSeconds > 0;
	if (newRoundCountdownTimer !== null) {
		clearTimeout(newRoundCountdownTimer);
		newRoundCountdownTimer = null;
	}
	newRoundCountdownSeconds = 0;
	if (newRoundControls) {
		newRoundControls.classList.remove("new-round-countdown-active");
	}
	startButton.classList.remove("new-round-countdown-active");
	if (newRoundCountdown) {
		newRoundCountdown.classList.add("hidden");
	}
	if (newRoundCancelButton) {
		newRoundCancelButton.classList.add("hidden");
		newRoundCancelButton.classList.remove("new-round-countdown-active");
	}
	if (newRoundCountdownValue) {
		newRoundCountdownValue.textContent = String(
			NEW_ROUND_COUNTDOWN_SECONDS,
		);
	}
	if (!newRoundCountdown || !newRoundCountdownValue) {
		setStartButtonLabel("New Round");
	}
	if (notify && wasActive) {
		enqueueNotification("New round countdown canceled.");
	}
}

function tickNewRoundCountdown() {
	newRoundCountdownSeconds--;
	if (newRoundCountdownSeconds <= 0) {
		clearNewRoundCountdown({ notify: false });
		preFlop();
		return;
	}
	showNewRoundCountdown(newRoundCountdownSeconds);
	newRoundCountdownTimer = setTimeout(
		tickNewRoundCountdown,
		NEW_ROUND_COUNTDOWN_INTERVAL,
	);
}

function startNewRoundCountdown() {
	clearNewRoundCountdown({ notify: false });
	if (SPEED_MODE || autoplayToGameEnd || shouldPauseForProfile()) {
		return;
	}
	newRoundCountdownSeconds = NEW_ROUND_COUNTDOWN_SECONDS;
	showNewRoundCountdown(newRoundCountdownSeconds);
	if (newRoundControls) {
		newRoundControls.classList.add("new-round-countdown-active");
	}
	startButton.classList.add("new-round-countdown-active");
	if (newRoundCancelButton) {
		newRoundCancelButton.classList.remove("hidden");
		newRoundCancelButton.classList.add("new-round-countdown-active");
	}
	newRoundCountdownTimer = setTimeout(
		tickNewRoundCountdown,
		NEW_ROUND_COUNTDOWN_INTERVAL,
	);
}

function cancelNewRoundCountdown() {
	clearNewRoundCountdown({ notify: true });
}

/* --------------------------------------------------------------------------------------------------
Notification And Playback Helpers
---------------------------------------------------------------------------------------------------*/

function isFastPlaybackActive() {
	return SPEED_MODE || handFastForwardActive || autoplayToGameEnd;
}

function isTurboPlaybackActive() {
	return handFastForwardActive || autoplayToGameEnd;
}

function getActionLabelDuration() {
	if (SPEED_MODE) {
		return 0;
	}
	if (isTurboPlaybackActive()) {
		return FAST_FORWARD_ACTION_LABEL_DURATION;
	}
	return ACTION_LABEL_DURATION;
}

function getPlayerActionNotificationText(playerName, actionName, amount = 0) {
	switch (actionName) {
		case "fold":
			return `${playerName} folded.`;
		case "check":
			return `${playerName} checked.`;
		case "call":
			return `${playerName} called ${amount}.`;
		case "bet":
			return `${playerName} bet ${amount}.`;
		case "raise":
			return `${playerName} raised to ${amount}.`;
		case "allin":
			return `${playerName} is all-in.`;
		default:
			return `${playerName} did something…`;
	}
}

function logSkippedPlayerActionProbability(
	player,
	action,
	skipProbabilityLogReason,
) {
	switch (skipProbabilityLogReason) {
		case "allin-runout-preflop":
			logFlow("winProbability: preflop all-in runout pending", {
				action,
				name: player.name,
			});
			break;
		case "fold-preflop":
			logFlow("winProbability: preflop fold skipped", {
				name: player.name,
			});
			break;
	}
}

function getRunoutPhaseDelay() {
	if (SPEED_MODE) {
		return 0;
	}
	if (isTurboPlaybackActive()) {
		return FAST_FORWARD_RUNOUT_PHASE_DELAY;
	}
	return RUNOUT_PHASE_DELAY;
}

function deliverNotification(msg) {
	// newest message first for tracking
	if (logList) {
		const logEntry = document.createElement("div");
		logEntry.textContent = msg;
		logList.prepend(logEntry);
	}
	notifArr.unshift(msg);
	if (notifArr.length > MAX_ITEMS) notifArr.pop();
	syncLogUi();
	renderNotificationBar(notification, [msg]);
	logHistory(msg);
}

function syncRuntimePlayback() {
	setBotPlaybackFast(handFastForwardActive || autoplayToGameEnd);
}

function clearChipTransferFinishTimer() {
	if (chipTransferFinishTimer === null) {
		return;
	}
	clearTimeout(chipTransferFinishTimer);
	chipTransferFinishTimer = null;
}

function enqueueNotification(msg) {
	deliverNotification(msg);
}

function clearActionLabels() {
	gameState.players.forEach((player) => {
		clearPlayerActionLabel(player);
	});
}

function getHumanPlayers() {
	return gameState.players.filter((p) => !p.isBot);
}

function getHumansWithChipsCount() {
	return gameState.players.filter((p) => !p.isBot && p.chips > 0).length;
}

function updateFastForwardButton() {
	if (!fastForwardButton) {
		return;
	}
	const humanPlayers = getHumanPlayers();
	const noHumanCanAct = humanPlayers.length === 0 ||
		humanPlayers.every((player) => player.folded);
	const shouldShow = !SPEED_MODE &&
		hadHumansAtStart &&
		gameState.handInProgress &&
		!gameState.gameFinished &&
		!handFastForwardActive &&
		!autoplayToGameEnd &&
		noHumanCanAct;
	fastForwardButton.classList.toggle("hidden", !shouldShow);
}

function resetRuntimeFastForward() {
	handFastForwardActive = false;
	autoplayToGameEnd = false;
	syncRuntimePlayback();
	updateFastForwardButton();
}

function activateFastForward() {
	if (
		!gameState.handInProgress || handFastForwardActive ||
		autoplayToGameEnd || SPEED_MODE
	) {
		return;
	}
	handFastForwardActive = true;
	clearActionLabels();
	syncRuntimePlayback();
	updateFastForwardButton();
	if (runoutPhaseTimer) {
		clearTimeout(runoutPhaseTimer);
		runoutPhaseTimer = null;
		setPhase();
	}
}

/* --------------------------------------------------------------------------------------------------
Coach Panel (Solo vs Bots only)
---------------------------------------------------------------------------------------------------*/

// Hidden with several humans on one device: the panel would reveal the active player's cards.
function updateCoachPanel() {
	const isAvailable = coachState.enabled && !SPEED_MODE && getHumanPlayers().length === 1 &&
		gameState.gameStarted && !gameState.gameFinished;
	coachPanel.classList.toggle("hidden", !isAvailable);
	coachButton.textContent = coachState.enabled ? "Coach on" : "Coach off";
}

function renderCoachStages() {
	coachStageEls.forEach((stageEl) => {
		const equity = coachState.equityByPhase[stageEl.dataset.phase];
		stageEl.querySelector(".coach-value").textContent = equity === undefined ? "-" : `${Math.round(equity * 100)}%`;
	});
}

function resetCoach() {
	coachState.equityByPhase = {};
	coachAdviceEl.classList.add("hidden");
	coachHandEl.textContent = "";
	renderCoachStages();
	updateCoachPanel();
}

function showCoachAdvice(player) {
	updateCoachPanel();
	if (coachPanel.classList.contains("hidden")) {
		return;
	}
	const communityCards = getCommunityCardCodes();
	const opponentCount = gameState.players.filter((candidate) => candidate !== player && !candidate.folded).length;
	const toCall = Math.min(Math.max(gameState.currentBet - player.roundBet, 0), player.chips);
	const result = estimateHumanEquity(player.holeCards, communityCards, opponentCount);
	const advice = getHumanAdvice({
		equity: result.equity,
		toCall,
		pot: gameState.pot,
		opponentCount,
	});
	coachState.equityByPhase[getCurrentPhase(gameState.currentPhaseIndex)] = result.equity;
	renderCoachStages();
	coachHandEl.textContent = getPlayerHandStrengthLabel(player, communityCards) || "Hole cards only";
	coachOddsEl.textContent = `Win ${Math.round(result.win * 100)}% | Tie ${Math.round(result.tie * 100)}% | ` +
		(toCall > 0
			? `Pot odds ${Math.round(toCall / (gameState.pot + toCall) * 100)}%`
			: "No bet to call");
	coachDoEl.textContent = advice.doText;
	coachDontEl.textContent = advice.dontText;
	coachAdviceEl.classList.remove("hidden");
}

function setCoachEnabled(enabled) {
	coachState.enabled = enabled;
	try {
		getLocalStorage()?.setItem(COACH_STORAGE_KEY, enabled ? "on" : "off");
	} catch (error) {
		console.warn("coach setting write failed", error);
	}
	updateCoachPanel();
}

const humanTurnController = createHumanTurnController({
	foldButton,
	actionButton,
	amountControls,
	amountSlider,
	sliderOutput,
	decrementButton: amountDecrementButton,
	incrementButton: amountIncrementButton,
	actionStep: CHIP_UNIT,
	onControlsHidden: () => {
		updateFastForwardButton();
		coachAdviceEl.classList.add("hidden");
	},
	onNewTurn: playTurnChime,
	setActiveTurnPlayer,
	applyTurnAction,
	continueAfterResolvedTurn,
	getPlayerActionState: (player) => getPlayerActionState(gameState, player),
	getResolvedTurnMeta,
});

/* --------------------------------------------------------------------------------------------------
Card Visibility, Hand-Strength, Reveal, And Winner-Reaction Logic
---------------------------------------------------------------------------------------------------*/

function revealPlayerHoleCards(player) {
	setPlayerVisibleHoleCards(player, [true, true]);
}

function getCommunityCardCodes() {
	return gameState.communityCards.slice();
}

function revealActiveHoleCards() {
	gameState.players.filter((p) => !p.folded).forEach((p) => {
		revealPlayerHoleCards(p);
	});
	updateHandStrengthDisplays();
}

function formatCardLabel(cardCode) {
	if (!cardCode || cardCode.length < 2) {
		return "";
	}
	const rank = cardCode[0] === "T" ? "10" : cardCode[0];
	const suit = CARD_SUIT_SYMBOLS[cardCode[1]] || cardCode[1];
	return `${rank}${suit}`;
}

function applyBotReveal(player, revealDecision) {
	if (!revealDecision) {
		return;
	}
	if (gameState.spectatorMode) {
		updateHandStrengthDisplays();
		return;
	}
	const revealedCards = new Set(revealDecision.codes);
	setPlayerVisibleHoleCards(
		player,
		player.holeCards.map((cardCode) => revealedCards.has(cardCode)),
	);
	updateHandStrengthDisplays();
}

function getLuckyWinnerReactionGap(player, showdownPlayers = []) {
	const playerSnapshot = player?.lastNonFinalWinProbability;
	if (typeof playerSnapshot !== "number" || !Array.isArray(showdownPlayers)) {
		return null;
	}

	let hasOtherSnapshot = false;
	let highestSnapshot = playerSnapshot;
	showdownPlayers.forEach((showdownPlayer) => {
		if (showdownPlayer === player) {
			return;
		}
		const showdownSnapshot = showdownPlayer?.lastNonFinalWinProbability;
		if (typeof showdownSnapshot !== "number") {
			return;
		}
		hasOtherSnapshot = true;
		if (showdownSnapshot > highestSnapshot) {
			highestSnapshot = showdownSnapshot;
		}
	});

	if (!hasOtherSnapshot || playerSnapshot === highestSnapshot) {
		return null;
	}

	return highestSnapshot - playerSnapshot;
}

function getWinnerReactionEmoji(player, context) {
	if (context.revealedPlayers.has(player)) {
		return getRandomItem(WINNER_REACTION_EMOJIS.reveal);
	}

	if (context.activePlayerCount === 1) {
		return getRandomItem(WINNER_REACTION_EMOJIS.uncontested);
	}

	if (context.mainPotWinnerCount > 1) {
		return getRandomItem(WINNER_REACTION_EMOJIS.split);
	}

	if (context.hadShowdown) {
		const luckyGap = getLuckyWinnerReactionGap(
			player,
			context.showdownPlayers,
		);
		if (
			luckyGap !== null &&
			luckyGap >= WINNER_REACTION_LUCKY_MIN_GAP
		) {
			return getRandomItem(WINNER_REACTION_EMOJIS.lucky);
		}
	}

	const totalPayout = context.totalPayout;
	const stackBeforePayout = context.stackBeforePayout;
	const stackAfterPayout = stackBeforePayout + totalPayout;
	if (
		stackBeforePayout <= 6 * context.bigBlind &&
		stackAfterPayout >= 12 * context.bigBlind &&
		stackAfterPayout >= stackBeforePayout * 3
	) {
		return getRandomItem(WINNER_REACTION_EMOJIS.comeback);
	}

	if (context.hadShowdown) {
		const solvedHand = getVisibleSolvedHand(player, context.communityCards);
		if (solvedHand) {
			if (
				solvedHand.descr === "Royal Flush" ||
				WINNER_REACTION_MONSTER_HANDS.has(solvedHand.name)
			) {
				return getRandomItem(WINNER_REACTION_EMOJIS.monsterHand);
			}
			if (WINNER_REACTION_STRONG_HANDS.has(solvedHand.name)) {
				return getRandomItem(WINNER_REACTION_EMOJIS.strongHand);
			}
		}
	}

	if (totalPayout >= Math.max(12 * context.bigBlind, stackBeforePayout)) {
		return getRandomItem(WINNER_REACTION_EMOJIS.bigPot);
	}

	return getRandomItem(WINNER_REACTION_EMOJIS.fallback);
}

function triggerMainPotWinnerReactions(context) {
	if (isFastPlaybackActive() || context.mainPotWinners.length === 0) {
		return;
	}

	context.mainPotWinners.forEach((player) => {
		const totalPayout = context.totalPayoutByPlayer.get(player) || 0;
		if (totalPayout <= 0) {
			return;
		}
		const emoji = getWinnerReactionEmoji(player, {
			...context,
			totalPayout,
			stackBeforePayout: player.chips,
		});
		const visibleUntil = Date.now() + WINNER_REACTION_DURATION;
		player.winnerReactionEmoji = emoji;
		player.winnerReactionUntil = visibleUntil;
		showPlayerWinnerReaction(player, emoji, visibleUntil);
	});
}

function updateHandStrengthDisplays() {
	const communityCards = getCommunityCardCodes();
	gameState.players.forEach((player) =>
		renderPlayerSeat(player, communityCards)
	);
}

function updateWinProbabilityDisplays() {
	const communityCards = getCommunityCardCodes();
	gameState.players.forEach((player) =>
		renderPlayerSeat(player, communityCards)
	);
}

function computeSpectatorWinProbabilities(reason = "") {
	if (
		!gameState.spectatorMode &&
		!isAllInRunout(gameState.players, gameState.currentBet)
	) {
		return;
	}
	if (gameState.currentPhaseIndex === 0) {
		logFlow("winProbability: preflop skipped", { reason });
		updateWinProbabilityDisplays();
		return;
	}

	const communityCards = getCommunityCardCodes();
	const missingCount = 5 - communityCards.length;
	if (missingCount < 0) {
		logFlow("winProbability: invalid board state", {
			communityCards,
			missingCount,
		});
		return;
	}

	const activePlayers = gameState.players.filter((p) => !p.folded);
	if (activePlayers.length === 0) {
		updateWinProbabilityDisplays();
		return;
	}

	gameState.players.forEach((p) => {
		p.winProbability = p.folded ? 0 : null;
	});
	const result = calculateWinProbabilities(
		gameState.players,
		communityCards,
		gameState.deck,
	);

	if (result.status === "invalid_board") {
		logFlow("winProbability: invalid board state", {
			communityCards,
			missingCount,
		});
		return;
	}

	if (result.status === "no_players") {
		updateWinProbabilityDisplays();
		return;
	}

	if (result.status === "too_many_boards") {
		logFlow("winProbability: skipped heavy enumeration", {
			phase: getCurrentPhase(gameState.currentPhaseIndex),
			reason,
			missingCount,
			totalBoards: result.totalBoards,
			deckSize: gameState.deck.length,
		});
		updateWinProbabilityDisplays();
		return;
	}

	if (result.status === "no_boards") {
		logFlow("winProbability: no boards to evaluate", {
			deckSize: gameState.deck.length,
			missingCount,
		});
		updateWinProbabilityDisplays();
		return;
	}

	result.activePlayers.forEach((player) => {
		player.winProbability = result.probabilities.get(player) ?? null;
		if (missingCount > 0 && typeof player.winProbability === "number") {
			player.lastNonFinalWinProbability = player.winProbability;
		}
	});

	updateWinProbabilityDisplays();

	logFlow("winProbability", {
		phase: getCurrentPhase(gameState.currentPhaseIndex),
		reason,
		missingCount,
		totalBoards: result.totalBoards,
		boards: result.boardsSeen,
		players: result.activePlayers.map((player) => ({
			name: player.name,
			winProbability: Number(player.winProbability.toFixed(2)),
		})),
	});
}

/* --------------------------------------------------------------------------------------------------
Game Setup And Hand Lifecycle
---------------------------------------------------------------------------------------------------*/

function startGame() {
	if (!gameState.gameStarted) {
		const namedHumanCount = seatRefs.filter((seatRef) =>
			!seatRef.seatEl.classList.contains("hidden") && seatRef.nameEl.textContent.trim() !== ""
		).length;
		if (namedHumanCount !== 1) {
			enqueueNotification("Enter one player name. Empty seats are filled by bots.");
			return;
		}

		resetRuntimeFastForward();
		totalHands = 0;
		gameState.handId = 0;
		gameState.nextDecisionId = 1;
		gameState.blindLevel = 0;
		gameState.smallBlind = INITIAL_SMALL_BLIND;
		gameState.bigBlind = INITIAL_BIG_BLIND;
		gameState.lastRaise = INITIAL_BIG_BLIND;
		gameState.handInProgress = false;
		createPlayers();
		hadHumansAtStart = gameState.players.some((player) => !player.isBot);
		currentGameSaveEligible = hasExactlyOneHumanPlayer(gameState.players);
		currentTournamentId = currentGameSaveEligible && !SPEED_MODE ? crypto.randomUUID() : null;
		currentTournamentResultSaved = false;
		if (currentGameSaveEligible && !SPEED_MODE) {
			const human = gameState.allPlayers.find((player) => !player.isBot);
			human.readHistory = playerProfile ? getPlayerReadHistory(playerProfile, currentTournamentId) : null;
		}
		if (gameState.players.length > 1) {
			seatRefs.forEach((seatRef) =>
				renderSeatSetupState(seatRef, {
					nameEditable: false,
					controlsVisible: false,
				})
			);
			startButton.classList.add("hidden");
			instructionsButton.classList.add("hidden");
			closeAllOverlays();
			gameState.gameStarted = true;

			preFlop();
		} else {
			hadHumansAtStart = false;
			currentGameSaveEligible = false;
			seatRefs.forEach((seatRef) => {
				if (seatRef.nameEl.textContent === "") {
					renderSeatSetupState(seatRef, { visible: true });
				}
			});
			gameState.players = [];
			gameState.allPlayers = [];
			enqueueNotification("Not enough players");
		}
	} else {
		// New Round
		preFlop();
	}
}

function positionUserSeat() {
	const userSeatRef = seatRefs.find((seatRef) =>
		!seatRef.seatEl.classList.contains("hidden") &&
		!seatRef.seatEl.classList.contains("bot")
	);

	for (const seatRef of seatRefs) {
		seatRef.seatEl.classList.toggle("user-seat", seatRef === userSeatRef);
	}

	if (!userSeatRef) {
		return;
	}

	const orderedSeatRefs = seatRefs.filter((seatRef) => seatRef !== userSeatRef);
	orderedSeatRefs.splice(4, 0, userSeatRef);
	const tableMiddle = document.querySelector("#table-middle");
	for (const seatRef of orderedSeatRefs) {
		tableMiddle.parentNode.insertBefore(seatRef.seatEl, tableMiddle);
	}
}

function createPlayers() {
	gameState.players = [];
	gameState.allPlayers = [];
	let botIndex = 1;
	for (const seatRef of seatRefs) {
		seatRef.playerSeatIndex = null;
		seatRef.clearActionLabelState = null;
		seatRef.clearWinnerReactionState = null;
		if (seatRef.seatEl.classList.contains("hidden")) {
			continue;
		}
		if (seatRef.nameEl.textContent.trim() === "") {
			seatRef.nameEl.textContent = BOT_NAMES[(botIndex - 1) % BOT_NAMES.length];
			botIndex++;
			renderSeatSetupState(seatRef, { isBot: true });
		} else {
			renderSeatSetupState(seatRef, { isBot: false });
		}
	}

	positionUserSeat();

	const activeSeatRefs = seatRefs.filter((seatRef) =>
		!seatRef.seatEl.classList.contains("hidden")
	);
	for (const seatRef of activeSeatRefs) {
		const seatIndex = gameState.players.length;
		const playerState = {
			name: seatRef.nameEl.textContent,
			isBot: seatRef.seatEl.classList.contains("bot"),
			seatSlot: seatRef.seatSlot,
			winnerReactionEmoji: "",
			winnerReactionUntil: 0,
			isWinner: false,
			actionState: null,
			winProbability: null,
			lastNonFinalWinProbability: null,
			seatIndex,
			holeCards: [null, null],
			visibleHoleCards: [false, false],
			dealer: false,
			smallBlind: false,
			bigBlind: false,
			folded: false,
			chips: 2000,
			allIn: false,
			totalBet: 0,
			roundBet: 0,
			stats: {
				hands: 0,
				handsWon: 0,
				flopsSeen: 0,
				handsWonAfterFlop: 0,
				vpip: 0,
				pfr: 0,
				threeBets: 0,
				threeBetOpportunities: 0,
				foldsToThreeBet: 0,
				foldToThreeBetOpportunities: 0,
				raisesFirstIn: 0,
				raiseFirstInOpportunities: 0,
				stealAttempts: 0,
				stealOpportunities: 0,
				foldsBigBlindToSteal: 0,
				bigBlindStealOpportunities: 0,
				flopCbets: 0,
				flopCbetOpportunities: 0,
				foldsToFlopCbet: 0,
				foldToFlopCbetOpportunities: 0,
				calls: 0,
				aggressiveActs: 0,
				reveals: 0,
				showdowns: 0,
				showdownsWon: 0,
				folds: 0,
				foldsPreflop: 0,
				foldsPostflop: 0,
				allins: 0,
				allinCalls: 0,
				aggressiveAllins: 0,
			},
			botLine: {
				preflopAggressor: false,
				cbetIntent: null,
				barrelIntent: null,
				cbetMade: false,
				barrelMade: false,
				nonValueAggressionMade: false,
				checkRaiseIntent: null,
				passiveValueCheckIntent: null,
			},
			spotState: createPlayerSpotState(),
		};
		bindSeatRefPlayer(playerState);
		gameState.players.push(playerState);
	}
	renderPlayerChipStacks();
	gameState.players.forEach((player) => {
		renderPlayerTotal(player);
		resetPlayerRoundBet(player);
		renderPlayerHoleCards(player);
	});
	gameState.allPlayers = gameState.players.slice();
}

function setDealer() {
	const dealerPlan = advanceDealer(gameState.players);
	if (!dealerPlan) {
		return;
	}
	applyPlayerPatches(dealerPlan.playerPatches);
	gameState.players = dealerPlan.players;
	if (dealerPlan.previousDealer) {
		renderPlayerSeat(dealerPlan.previousDealer);
	}
	renderPlayerSeat(dealerPlan.dealer);

	enqueueNotification(`${gameState.players[0].name} is Dealer.`);
}

function updateBlindLevelForCurrentHand() {
	const blindLevelUpdate = getBlindLevelUpdateForHand(totalHands, gameState);
	if (!blindLevelUpdate) {
		return;
	}

	applyGameStatePatch(blindLevelUpdate.gameStatePatch);
	if (blindLevelUpdate.blindsChanged) {
		enqueueNotification(
			`Blinds are now ${gameState.smallBlind}/${gameState.bigBlind}.`,
		);
		if (tableBlinds) {
			tableBlinds.classList.add("blind-increase");
			clearTimeout(blindIncreaseTimer);
			blindIncreaseTimer = setTimeout(() => {
				tableBlinds.classList.remove("blind-increase");
				blindIncreaseTimer = null;
			}, BLIND_INCREASE_DURATION);
		}
	}
}

function setBlinds() {
	updateBlindLevelForCurrentHand();

	const blindPlan = postBlinds(gameState);
	applyPlayerPatches(blindPlan.playerPatches);
	applyGameStatePatch(blindPlan.gameStatePatch);
	blindPlan.playerPatches.forEach(({ player }) => {
		renderPlayerSeat(player);
	});
	renderPot();
	renderBlinds();

	enqueueNotification(
		`${blindPlan.smallBlindPlayer.name} posted small blind of ${blindPlan.smallBlindAmount}.`,
	);
	enqueueNotification(
		`${blindPlan.bigBlindPlayer.name} posted big blind of ${blindPlan.bigBlindAmount}.`,
	);
}

function dealCards() {
	const dealPlan = dealHoleCardsForNewHand(gameState);
	applyPlayerPatches(dealPlan.playerPatches);
	applyGameStatePatch(dealPlan.gameStatePatch);

	dealPlan.dealtPlayers.forEach(({ player }) => {
		renderPlayerHoleCards(player);
	});
}

// Execute the standard pre-flop steps: rotate dealer, post blinds, deal cards, start betting.
function preFlop() {
	// --- Hand Start And Reset ---------------------------------------------------
	setCurrentFlowState({ type: "hand-start" });
	clearNewRoundCountdown({ notify: false });
	if (runoutPhaseTimer) {
		clearTimeout(runoutPhaseTimer);
		runoutPhaseTimer = null;
	}
	clearChipTransferFinishTimer();
	clearChipTransferAnimation(tableRenderTarget);
	resetCoach();
	if (totalHands > 0) {
		const botPlayers = gameState.players
			.filter((player) => player.isBot)
			.sort((first, second) => first.seatSlot - second.seatSlot);
		botPlayers.forEach((player, index) => {
			player.name = BOT_NAMES[(totalHands + index) % BOT_NAMES.length];
			seatRefs[player.seatSlot].nameEl.textContent = player.name;
		});
	}

	startButton.classList.add("hidden");
	closeAllOverlays({ keepProfile: !shouldPauseForProfile() });
	setSummaryButtonsVisible(false);
	clearActionLabels();
	clearActiveTurnPlayer(false);

	const nextHandPlan = createNextHandTransitionPlan(gameState, totalHands + 1);
	applyPlayerPatches(nextHandPlan.playerPatches);
	applyGameStatePatch(nextHandPlan.gameStatePatch);

	nextHandPlan.playerPatches.forEach(({ player }) => {
		clearPlayerWinnerReaction(player);
		renderPlayerSeat(player);
		renderPlayerHoleCards(player);
	});
	setCommunityCards(gameState.communityCards);

	nextHandPlan.bustedPlayers.forEach((player) => {
		renderSeatSetupState(getSeatRef(player), { visible: false });
		enqueueNotification(`${player.name} is out of the game!`);
		logFlow("player_bust", { name: player.name });
		logSpeedmodeEvent("player_bust", {
			handId: gameState.handId,
			player: player.name,
			seatIndex: player.seatIndex,
		});
	});

	updateWinProbabilityDisplays();
	updateHandStrengthDisplays();

	// --- Game Over Check ---------------------------------------------------------
	// GAME OVER: only one player left at the table
	if (nextHandPlan.type === "game-over") {
		const champion = nextHandPlan.champion;
		clearActiveTurnPlayer(false);
		enqueueNotification(`${champion.name} wins the game! 🏆`);
		// Reveal champion's stack
		renderPlayerTotal(champion);
		renderPlayerSeat(champion);
		logFlow("tournament_end", { champion: champion.name });
		humanTurnController.hide();
		resetRuntimeFastForward();
		if (!SPEED_MODE) {
			renderStatsOverlay();
			setSummaryButtonsVisible(true);
		}
		if (currentGameSaveEligible) {
			removeSavedGameSnapshot();
		}
		return; // skip the rest of preFlop()
	}
	// ----------------------------------------------------------

	// --- Dealer, Blinds, Deal, And First Round ----------------------------------
	totalHands++;
	updateFastForwardButton();

	// Assign dealer
	setDealer();

	// post blinds
	setBlinds();
	const handStartPlayers = buildSpeedmodeHandStartPlayers(gameState.players);

	// Shuffle and deal new hole cards
	dealCards();
	logSpeedmodeEvent("hand_start", {
		handId: gameState.handId,
		blindLevel: gameState.blindLevel,
		smallBlind: gameState.smallBlind,
		bigBlind: gameState.bigBlind,
		dealerSeatIndex: gameState.players.find((player) =>
			player.dealer
		)?.seatIndex ?? null,
		communityCards: [],
		players: handStartPlayers,
	});

	// Start first betting round (preflop)
	startBettingRound();
}

function dealCommunityCards(amount) {
	const dealPlan = dealCommunityCardsForPhase(
		gameState,
		amount,
		communityCardSlots.length,
	);
	if (!dealPlan) {
		console.warn("Not enough empty slots for", amount);
		logFlow("dealCommunityCards: not enough slots");
		return;
	}
	applyPlayerPatches(dealPlan.playerPatches);
	applyGameStatePatch(dealPlan.gameStatePatch);
	renderTableCommunityCards(communityCardSlots, gameState.communityCards);
	updateHandStrengthDisplays();
	if (
		gameState.spectatorMode ||
		isAllInRunout(gameState.players, gameState.currentBet)
	) {
		computeSpectatorWinProbabilities("dealCommunityCards");
	}
}

function setPhase() {
	logFlow("setPhase", {
		phase: getCurrentPhase(gameState.currentPhaseIndex),
	});
	const phasePlan = getNextPhasePlan(gameState);
	if (phasePlan.botIntentResetReason) {
		clearBotCheckRaiseIntents(phasePlan.botIntentResetReason);
		clearBotPassiveValueCheckIntents(phasePlan.botIntentResetReason);
	}
	if (phasePlan.reason === "onlyActivePlayer") {
		return doShowdown();
	}

	applyGameStatePatch(phasePlan.gameStatePatch);
	applyHandContextPatch(phasePlan.handContextPatch);

	switch (phasePlan.phase) {
		case "flop":
			dealCommunityCards(phasePlan.cardsToDeal);
			enqueueNotification("Flop (3 cards) dealt.");
			startBettingRound();
			break;
		case "turn":
			dealCommunityCards(phasePlan.cardsToDeal);
			enqueueNotification("Turn (4th card) dealt.");
			startBettingRound();
			break;
		case "river":
			dealCommunityCards(phasePlan.cardsToDeal);
			enqueueNotification("River (5th card) dealt.");
			startBettingRound();
			break;
		case "showdown":
			doShowdown();
			break;
	}
}

function queueRunoutPhaseAdvance(reason = "") {
	humanTurnController.hide();
	setCurrentFlowState({
		type: "runout",
		reason,
		phaseIndex: gameState.currentPhaseIndex,
	});
	const runoutPhaseDelay = getRunoutPhaseDelay();
	if (
		!isAllInRunout(gameState.players, gameState.currentBet) ||
		runoutPhaseDelay === 0
	) {
		saveCurrentGameSnapshot();
		return setPhase();
	}
	if (runoutPhaseTimer) {
		return;
	}
	logFlow("delay runout phase", {
		reason,
		phase: getCurrentPhase(gameState.currentPhaseIndex),
		delay: runoutPhaseDelay,
	});
	runoutPhaseTimer = setTimeout(() => {
		runoutPhaseTimer = null;
		setPhase();
	}, runoutPhaseDelay);
	saveCurrentGameSnapshot();
}

/* --------------------------------------------------------------------------------------------------
Turn Handling And Betting Round Flow
---------------------------------------------------------------------------------------------------*/

function notifyPlayerAction(player, action = "", amount = 0, actionMeta = {}, displayAction = action) {
	recordPlayerActionStats(gameState, player, action, actionMeta);

	const msg = getPlayerActionNotificationText(player.name, displayAction, amount);
	if (action) {
		setPlayerActionState(
			player,
			action,
			Date.now() + getActionLabelDuration(),
		);
	} else {
		clearPlayerActionState(player);
	}

	renderPlayerResolvedAction(player);

	const followUpEffects = getPlayerActionFollowUpEffects(
		gameState,
		player,
		action,
	);
	if (followUpEffects.clearWinProbability) {
		player.winProbability = 0;
	}
	if (followUpEffects.revealActiveHoleCards) {
		revealActiveHoleCards();
	} else if (followUpEffects.refreshHandStrength) {
		updateHandStrengthDisplays();
	}
	if (followUpEffects.recomputeSpectatorWinProbabilities) {
		computeSpectatorWinProbabilities(followUpEffects.probabilityReason);
	} else if (followUpEffects.skipProbabilityLogReason) {
		logSkippedPlayerActionProbability(
			player,
			action,
			followUpEffects.skipProbabilityLogReason,
		);
	}
	updateFastForwardButton();
	enqueueNotification(msg);
}

function setActiveTurnPlayer(player) {
	gameState.activeSeatIndex = player.seatIndex;
	renderSeatActiveStates(seatRefs, gameState.activeSeatIndex);
	if (gameState.players.filter((currentPlayer) => !currentPlayer.isBot).length > 1) {
		gameState.players.forEach((currentPlayer) => {
			if (currentPlayer.isBot) {
				return;
			}
			currentPlayer.visibleHoleCards = currentPlayer === player
				? [true, true]
				: [false, false];
		});
		updateHandStrengthDisplays();
	}
}

function clearActiveTurnPlayer() {
	renderSeatActiveStates(seatRefs, null);
	if (gameState.activeSeatIndex === null) {
		return;
	}
	gameState.activeSeatIndex = null;
	if (gameState.players.filter((player) => !player.isBot).length > 1) {
		gameState.players.forEach((player) => {
			if (!player.isBot) {
				player.visibleHoleCards = [false, false];
			}
		});
		updateHandStrengthDisplays();
	}
}

function continueAfterResolvedTurn({
	player,
	cycles,
	nextPlayer,
	logPrefix,
	advanceReason,
}) {
	const continuation = getResolvedTurnContinuation(gameState, cycles);
	if (continuation.type === "next") {
		logFlow(`${logPrefix} next`, { name: player.name });
		nextPlayer();
	} else if (continuation.type === "wait") {
		logFlow(`${logPrefix} wait`, { name: player.name });
		nextPlayer();
	} else {
		clearActiveTurnPlayer(false);
		logFlow(`${logPrefix} advance`, { name: player.name });
		queueRunoutPhaseAdvance(advanceReason);
	}
}

function getResolvedTurnMeta(resolvedAction) {
	if (resolvedAction?.action === "fold") {
		return {
			logPrefix: "fold",
			advanceReason: "fold",
		};
	}
	if (resolvedAction?.action === "allin") {
		return {
			logPrefix: "human",
			advanceReason: "human-allin",
		};
	}
	return {
		logPrefix: "human",
		advanceReason: "human",
	};
}

function applyResolvedTurnActionPatches(player, resolvedAction) {
	Object.assign(player, resolvedAction.playerPatch);
	Object.assign(gameState, resolvedAction.gameStatePatch);

	if (Object.keys(resolvedAction.playerPatch).length > 0) {
		renderPlayerSeat(player);
	}
	if (
		Object.prototype.hasOwnProperty.call(
			resolvedAction.gameStatePatch,
			"pot",
		)
	) {
		renderPot();
	}
}

function applyTurnAction(player, actionRequest) {
	const isOpeningBet = actionRequest.action === "raise" &&
		gameState.currentPhaseIndex > 0 &&
		gameState.currentBet === 0;
	const resolvedAction = resolveTurnAction(gameState, player, actionRequest);
	if (!resolvedAction) {
		return null;
	}

	Object.assign(resolvedAction.actionMeta, getPlayerActionStatsContext(gameState, player));
	applyResolvedTurnActionPatches(player, resolvedAction);
	notifyPlayerAction(
		player,
		resolvedAction.action,
		resolvedAction.amount,
		resolvedAction.actionMeta,
		isOpeningBet ? "bet" : resolvedAction.action,
	);
	return resolvedAction;
}

function runBotTurn({ player, cycles, nextPlayer }) {
	setActiveTurnPlayer(player);
	humanTurnController.hide();
	clearPlayerActionLabel(player);
	clearSeatActionVisualState(getSeatRef(player));
	enqueueBotAction(() => {
		const decision = chooseBotAction(player, gameState);
		const actionRequest = normalizeBotActionRequest(decision);
		let resolvedAction = applyTurnAction(player, actionRequest);
		if (!resolvedAction) {
			logFlow("bot action fallback", {
				name: player.name,
				decision: decision?.action ?? null,
			});
			const fallbackActionState = getPlayerActionState(gameState, player);
			resolvedAction = applyTurnAction(
				player,
				fallbackActionState.canCheck
					? { action: "check" }
					: { action: "fold" },
			);
		}
		continueAfterResolvedTurn({
			player,
			cycles,
			nextPlayer,
			logPrefix: "bot",
			advanceReason: "bot",
		});
	});
}

function startBettingRound(options = {}) {
	// --- Round Reset -------------------------------------------------------------
	const shouldResetRound = options.resetRound !== false;
	if (shouldResetRound) {
		const roundStartPlan = createBettingRoundStartPlan(gameState);
		if (roundStartPlan.botIntentResetReason) {
			clearBotCheckRaiseIntents(roundStartPlan.botIntentResetReason);
			clearBotPassiveValueCheckIntents(roundStartPlan.botIntentResetReason);
		}
		applyPlayerPatches(roundStartPlan.playerPatches);
		applyGameStatePatch(roundStartPlan.gameStatePatch);
		applyHandContextPatch(roundStartPlan.handContextPatch);
		roundStartPlan.playerPatches.forEach(({ player, patch }) => {
			if ("roundBet" in patch) {
				renderPlayerSeat(player);
			}
		});
	}
	logFlow("startBettingRound", {
		phase: getCurrentPhase(gameState.currentPhaseIndex),
		currentBet: gameState.currentBet,
		lastRaise: gameState.lastRaise,
		order: gameState.players.map((p) => p.name),
		resume: !shouldResetRound,
	});
	// Clear action indicators from the previous betting round
	clearActiveTurnPlayer(false);
	if (shouldResetRound) {
		gameState.players.forEach((player) => {
			clearSeatActionVisualState(getSeatRef(player), { preserveAllIn: true });
		});
	}
	const startExit = getBettingRoundStartExit(gameState);
	if (startExit) {
		logFlow("skip betting round", {
			active: startExit.activePlayerCount,
			actionable: startExit.actionablePlayerCount,
		});
		clearActiveTurnPlayer(false);
		return queueRunoutPhaseAdvance(startExit.reason);
	}

	let progressState = normalizeSavedProgressState(options.progressState) ||
		createBettingRoundProgressState(gameState);
	const loggedStartPlayer = gameState.players.length > 0
		? gameState.players[progressState.nextIndex % gameState.players.length]
		: null;

	logFlow("betting start index", {
		index: progressState.nextIndex,
		player: loggedStartPlayer?.name ?? null,
	});

	// --- Turn Loop ----------------------------------------------------------------
	function nextPlayer() {
		const step = getNextBettingRoundStep(gameState, progressState);
		if (step.progressState) {
			progressState = step.progressState;
		}

		if (step.type === "advance" && step.reason === "nextPlayer") {
			logFlow("no actionable players, advance phase (nextPlayer)", {
				active: step.activePlayers.map((p) => ({
					name: p.name,
					allIn: p.allIn,
					roundBet: p.roundBet,
				})),
			});
			clearActiveTurnPlayer(false);
			return queueRunoutPhaseAdvance("nextPlayer");
		}

		logFlow(
			"nextPlayer",
			{
				index: step.index,
				cycles: step.previousCycles,
				name: step.player.name,
				folded: step.player.folded,
				allIn: step.player.allIn,
				roundBet: step.player.roundBet,
			},
		);

		if (step.reason === "foldedAllIn") {
			logFlow("skip folded/allin", { name: step.player.name });
			return setTimeout(nextPlayer, 0); // avoid recursive stack growth
		}

		if (step.reason === "waitUncalled") {
			logFlow("already matched bet", {
				name: step.player.name,
				cycles: step.cycles,
			});
			logFlow("wait uncalled", { name: step.player.name });
			return setTimeout(nextPlayer, 0); // schedule asynchronously to break call chain
		}

		if (step.type === "advance") {
			logFlow("already matched bet", {
				name: step.player.name,
				cycles: step.cycles,
			});
			logFlow("advance phase", { name: step.player.name });
			clearActiveTurnPlayer(false);
			return queueRunoutPhaseAdvance(step.reason);
		}

		if (step.reason === "firstPassMatched") {
			logFlow("already matched bet", {
				name: step.player.name,
				cycles: step.cycles,
			});
		}

		return runTurn(step.player, step.cycles, nextPlayer);
	}

	function runTurn(player, cycles, nextPlayer) {
		setCurrentFlowState(
			createActiveTurnFlowState(player, cycles, progressState),
		);

		// --- Bot Branch --------------------------------------------------------------
		// If this is a bot, choose an action based on hand strength
		if (player.isBot) {
			runBotTurn({
				player,
				cycles,
				nextPlayer,
			});
			saveCurrentGameSnapshot();
			return;
		}

		// --- Human Branch ------------------------------------------------------------
		showCoachAdvice(player);
		humanTurnController.runHumanTurn({
			player,
			cycles,
			nextPlayer,
		});
		saveCurrentGameSnapshot();
	}

	const resumeTurn = options.resumeTurn;
	if (
		resumeTurn &&
		Number.isFinite(resumeTurn.seatIndex) &&
		Number.isFinite(resumeTurn.cycles)
	) {
		const resumePlayer = gameState.players.find((player) =>
			player.seatIndex === resumeTurn.seatIndex
		);
		if (resumePlayer && !resumePlayer.folded && !resumePlayer.allIn) {
			runTurn(resumePlayer, resumeTurn.cycles, nextPlayer);
			return;
		}
	}

	nextPlayer();
}

/* --------------------------------------------------------------------------------------------------
Showdown And Payout Flow
---------------------------------------------------------------------------------------------------*/

// Build the synchronized payout transfer plan and let the shared table-view renderer
// animate the visible pot and stack counts from the final canonical state.
function getChipTransferStepCount() {
	if (isTurboPlaybackActive()) {
		return FAST_FORWARD_CHIP_TRANSFER_STEPS;
	}
	return DEFAULT_CHIP_TRANSFER_STEPS;
}

function getChipTransferDurationMs(amount) {
	if (isTurboPlaybackActive()) {
		return FAST_FORWARD_CHIP_TRANSFER_DURATION;
	}
	return Math.min(Math.max(amount * 20, 300), 3000);
}

function buildChipTransferState(transferQueue) {
	if (
		SPEED_MODE ||
		!Array.isArray(transferQueue) ||
		transferQueue.length === 0
	) {
		return null;
	}

	const startedAt = Date.now();
	return {
		id: nextChipTransferId++,
		startedAt,
		transfers: transferQueue.map((transfer) => ({
			seatIndex: transfer.player.seatIndex,
			amount: transfer.amount,
			durationMs: getChipTransferDurationMs(transfer.amount),
			stepCount: getChipTransferStepCount(),
		})),
	};
}

function applyChipTransferResults(commitPlan) {
	applyPlayerPatches(commitPlan.payoutPlayerPatches);
	applyGameStatePatch(commitPlan.payoutGameStatePatch);
}

function getChipTransferRemainingDuration(chipTransfer) {
	if (
		!chipTransfer || !Array.isArray(chipTransfer.transfers) ||
		chipTransfer.transfers.length === 0
	) {
		return 0;
	}

	const endAt = chipTransfer.transfers.reduce(
		(maxEndAt, transfer) =>
			Math.max(maxEndAt, chipTransfer.startedAt + transfer.durationMs),
		chipTransfer.startedAt,
	);
	return Math.max(0, Math.ceil(endAt - Date.now()));
}

function startChipTransferAnimation(commitPlan, onDone) {
	const transferQueue = commitPlan.transferQueue;
	if (!Array.isArray(transferQueue) || transferQueue.length === 0) {
		if (onDone) {
			onDone();
		}
		return;
	}

	clearChipTransferFinishTimer();
	clearChipTransferAnimation(tableRenderTarget);

	const chipTransfer = buildChipTransferState(transferQueue);
	gameState.chipTransfer = chipTransfer;
	applyChipTransferResults(commitPlan);

	if (!chipTransfer) {
		if (onDone) {
			onDone();
		}
		return;
	}

	renderChipTransferAnimation(tableRenderTarget, {
		finalPot: gameState.pot,
		players: getPlayerSeatRenderData(gameState.players),
		chipTransfer,
	});
	setCurrentFlowState({ type: "chip-transfer" });
	saveCurrentGameSnapshot();

	chipTransferFinishTimer = setTimeout(() => {
		chipTransferFinishTimer = null;
		gameState.chipTransfer = null;
		clearChipTransferAnimation(tableRenderTarget);
		if (onDone) {
			onDone();
		}
	}, getChipTransferRemainingDuration(chipTransfer));
}

function finishHandAfterShowdown() {
	const handEndPlan = createHandEndPlan(gameState);
	renderPlayerChipStacks();

	clearActiveTurnPlayer(false);
	applyGameStatePatch(handEndPlan.gameStatePatch);
	saveCompletedSoloTournament();
	renderPot();

	humanTurnController.hide();
	if (SPEED_MODE) {
		preFlop();
		return;
	}
	if (autoplayToGameEnd) {
		preFlop();
		return;
	}
	if (handFastForwardActive && getHumansWithChipsCount() === 0) {
		handFastForwardActive = false;
		autoplayToGameEnd = true;
		syncRuntimePlayback();
		updateFastForwardButton();
		preFlop();
		return;
	}
	handFastForwardActive = false;
	syncRuntimePlayback();
	updateFastForwardButton();
	renderStatsOverlay();
	setSummaryButtonsVisible(true);
	setStartButtonLabel("New Round");
	startButton.classList.remove("hidden");
	setCurrentFlowState({ type: "between-hands" });
	startNewRoundCountdown();
	saveCurrentGameSnapshot();
}

function doShowdown() {
	// --- Active Players And Showdown State ---------------------------------------
	const communityCards = getCommunityCardCodes();
	const showdownResult = resolveShowdown(
		gameState.players,
		communityCards,
		CHIP_UNIT,
	);
	const {
		activePlayers,
		contributors,
		hadShowdown,
		uncontestedWinner,
		mainPotWinners,
		winningPlayers,
		potResults,
		totalPayoutByPlayer,
		totalPot,
	} = showdownResult;
	const commitPlan = createShowdownCommitPlan(gameState, showdownResult);
	logSpeedmodeEvent("hand_result", {
		handId: gameState.handId,
		communityCards: communityCards.slice(),
		hadShowdown,
		uncontestedWinner: uncontestedWinner?.name ?? null,
		uncontestedWinnerSeatIndex: uncontestedWinner?.seatIndex ?? null,
		mainPotWinners: mainPotWinners.map((player) => player.name),
		mainPotWinnerSeatIndexes: mainPotWinners.map((player) =>
			player.seatIndex
		),
		winningPlayers: winningPlayers.map((player) => player.name),
		winningSeatIndexes: winningPlayers.map((player) => player.seatIndex),
		potResults: potResults.map((result) => ({ ...result })),
		totalPayoutByPlayer: buildSpeedmodePayoutByPlayer(totalPayoutByPlayer),
		totalPayoutBySeatIndex: buildSpeedmodePayoutBySeatIndex(
			totalPayoutByPlayer,
		),
		totalBetByPlayer: buildSpeedmodeTotalBetByPlayer(contributors),
		totalBetBySeatIndex: buildSpeedmodeTotalBetBySeatIndex(contributors),
		totalPot,
	});

	applyPlayerPatches(commitPlan.playerPatches);
	commitPlan.playerPatches.forEach(({ player }) => {
		renderPlayerSeat(player);
	});
	if (commitPlan.revealPlayers.length > 0) {
		updateHandStrengthDisplays();
	}
	commitPlan.mainPotWinners.forEach((player) => {
		renderSeatActiveState(getSeatRef(player), false);
	});

	if (uncontestedWinner) {
		const revealedPlayers = new Set();
		const revealDecision = getBotRevealDecision(
			uncontestedWinner,
			communityCards,
		);
		if (revealDecision) {
			revealedPlayers.add(uncontestedWinner);
			applyBotReveal(uncontestedWinner, revealDecision);
			if (uncontestedWinner?.stats) {
				uncontestedWinner.stats.reveals++;
			}
			enqueueNotification(
				`${uncontestedWinner.name} reveals ${
					revealDecision.codes.map(formatCardLabel).join(" ")
				}`,
			);
		}
		triggerMainPotWinnerReactions({
			activePlayerCount: activePlayers.length,
			bigBlind: gameState.bigBlind,
			communityCards,
			contributors,
			hadShowdown,
			mainPotWinnerCount: mainPotWinners.length,
			mainPotWinners,
			revealedPlayers,
			showdownPlayers: activePlayers,
			totalPayoutByPlayer,
		});
		enqueueNotification(`${uncontestedWinner.name} wins ${totalPot}!`);
		startChipTransferAnimation(commitPlan, () => {
			finishHandAfterShowdown();
		});
		return;
	}

	// Skip pure refund-only side pots in the log. They animate correctly, but they are not real wins.
	const filteredResults = potResults.filter((result) =>
		result.isRefundOnly !== true
	);

	// --- Notification Consolidation ----------------------------------------------
	// Consolidate notifications: if same player wins all pots, combine amounts
	if (filteredResults.length > 0) {
		const allSame = filteredResults.every((r) =>
			r.players.length === 1 &&
			r.players[0] === filteredResults[0].players[0]
		);
		if (allSame) {
			const total = filteredResults.reduce((sum, r) => sum + r.amount, 0);
			let msg = `${filteredResults[0].players[0]} wins ${total}`;
			if (filteredResults[0].hand) {
				msg += ` with ${filteredResults[0].hand}`;
			}
			enqueueNotification(msg);
		} else {
			filteredResults.forEach((r) => {
				if (r.players.length === 1) {
					let msg = `${r.players[0]} wins ${r.amount}`;
					if (r.hand) msg += ` with ${r.hand}`;
					enqueueNotification(msg);
				} else {
					enqueueNotification(
						`${r.players.join(" & ")} split ${r.amount}`,
					);
				}
			});
		}
	}

	triggerMainPotWinnerReactions({
		activePlayerCount: activePlayers.length,
		bigBlind: gameState.bigBlind,
		communityCards,
		contributors,
		hadShowdown,
		mainPotWinnerCount: mainPotWinners.length,
		mainPotWinners,
		revealedPlayers: new Set(),
		showdownPlayers: activePlayers,
		totalPayoutByPlayer,
	});

	// --- Payout Animation --------------------------------------------------------
	// Build one transfer plan and animate it on this local table.
	startChipTransferAnimation(commitPlan, () => {
		finishHandAfterShowdown();
	});
	return; // exit doShowdown early because UI flow continues in animation
}

/* --------------------------------------------------------------------------------------------------
Seat-Editing Helpers
---------------------------------------------------------------------------------------------------*/

function rotateSeat(ev) {
	const seatEl = ev.currentTarget.closest(".seat");
	const seatRef = seatRefs.find((currentSeatRef) => currentSeatRef.seatEl === seatEl);
	const rotation = Number.parseInt(seatEl?.dataset.rotation ?? "0", 10);
	renderSeatRotation(seatRef, rotation + 90);
}

function deletePlayer(ev) {
	const seatEl = ev.currentTarget.closest(".seat");
	const seatRef = seatRefs.find((currentSeatRef) => currentSeatRef.seatEl === seatEl);
	renderSeatSetupState(seatRef, { visible: false });
}

/* --------------------------------------------------------------------------------------------------
App Bootstrap And Public API
---------------------------------------------------------------------------------------------------*/

function init() {
	initSound();
	initSoundButton(soundButton);
	try {
		coachState.enabled = getLocalStorage()?.getItem(COACH_STORAGE_KEY) !== "off";
	} catch (error) {
		console.warn("coach setting read failed", error);
	}
	coachButton.addEventListener("click", () => setCoachEnabled(!coachState.enabled));
	updateCoachPanel();

	// Prevent framing
	if (globalThis.top !== globalThis.self) {
		try {
			globalThis.top.location.href = globalThis.location.href;
		} catch {
			alert("This game must run as a top-level page.");
			throw new Error(
				"This game must run as a top-level page.",
			);
		}
	}

	if (versionButton) {
		versionButton.textContent = `v${APP_VERSION}`;
	}

	document.addEventListener("touchstart", function () {}, false);
	document.querySelectorAll("img").forEach((image) => {
		image.classList.add("image-loading");
		const finishLoading = () => image.classList.remove("image-loading");
		image.addEventListener("load", finishLoading, { once: true });
		image.addEventListener("error", finishLoading, { once: true });
		if (image.complete) {
			finishLoading();
		}
	});
	document.addEventListener("keydown", (ev) => {
		if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
			ev.preventDefault();
			openCommandMenu();
			return;
		}
		if (ev.key === "Escape") {
			if (!commandMenu?.classList.contains("hidden")) {
				closeCommandMenu();
				return;
			}
			if (!isBlockingOverlayOpen()) {
				closeAllOverlays();
			}
			return;
		}
		if (ev.metaKey || ev.ctrlKey || ev.altKey || commandMenu && !commandMenu.classList.contains("hidden")) {
			return;
		}
		const key = ev.key.toLowerCase();
		if (key === "i") instructionsButton.click();
		if (key === "s") statsButton.click();
		if (key === "p") profileButton.click();
		if (key === "l") logButton.click();
		if (key === "v") versionButton.click();
		if (key === "m") soundButton.click();
		if (key === "f") foldButton.click();
		if (key === "c") actionButton.click();
		if (key === "enter") startButton.click();
	}, false);
	commandMenuInput?.addEventListener("input", () => {
		renderCommandMenu(commandMenuInput.value);
	}, false);
	document.querySelectorAll(".overlay-panel").forEach((panel) => {
		let startY = null;
		panel.addEventListener("touchstart", (event) => {
			startY = event.touches[0]?.clientY ?? null;
		}, { passive: true });
		panel.addEventListener("touchend", (event) => {
			if (startY === null) {
				return;
			}
			const endY = event.changedTouches[0]?.clientY ?? startY;
			if (endY - startY > 80) {
				const openPanel = Object.values(overlays).find(({ el }) => el === panel);
				if (openPanel?.blocking !== true) {
					closeAllOverlays();
				}
			}
			startY = null;
		}, { passive: true });
	});
	globalThis.addEventListener("popstate", () => {
		closeAllOverlays();
		closeCommandMenu();
	}, false);
	startButton.addEventListener("click", startGame, false);
	newRoundCancelButton.addEventListener(
		"click",
		cancelNewRoundCountdown,
		false,
	);
	instructionsButton.addEventListener(
		"click",
		() => openOverlay("instructions"),
		false,
	);
	versionButton.addEventListener(
		"click",
		() => openOverlay("version"),
		false,
	);
	notification.addEventListener("click", () => openOverlay("log"), false);
	statsButton.addEventListener("click", () => openOverlay("stats"), false);
	profileButton.addEventListener("click", () => openOverlay("profile"), false);
	profileCloseButton.addEventListener("click", () => closeOverlay("profile"), false);
	logButton.addEventListener("click", () => openOverlay("log"), false);
	fastForwardButton.addEventListener("click", activateFastForward, false);
	statsCloseButton.addEventListener(
		"click",
		() => closeOverlay("stats"),
		false,
	);
	logCloseButton.addEventListener("click", () => closeOverlay("log"), false);
	versionCloseButton.addEventListener(
		"click",
		() => closeOverlay("version"),
		false,
	);
	instructionsCloseButton.addEventListener(
		"click",
		() => closeOverlay("instructions"),
		false,
	);
	resumeContinueButton?.addEventListener("click", continueSavedGame, false);
	resumeNewButton?.addEventListener("click", discardSavedGame, false);
	overlayBackdrop.addEventListener("click", () => {
		if (!isBlockingOverlayOpen()) {
			closeAllOverlays();
		}
	}, false);
	globalThis.addEventListener("pagehide", handlePageLifecycleSave, false);
	globalThis.addEventListener(
		"beforeunload",
		handlePageLifecycleSave,
		false,
	);
	document.addEventListener(
		"visibilitychange",
		() => {
			if (document.visibilityState === "hidden") {
				handlePageLifecycleSave();
			}
		},
		false,
	);
	humanTurnController.init();
	renderPot();
	renderBlinds();
	renderTableCommunityCards(communityCardSlots, gameState.communityCards);

	for (const rotateIcon of rotateIcons) {
		rotateIcon.addEventListener("click", rotateSeat, false);
	}
	for (const closeButton of closeButtons) {
		closeButton.addEventListener("click", deletePlayer, false);
	}
	if (!SPEED_MODE) {
		const storage = getLocalStorage();
		playerProfile = storage ? readPlayerProfile(storage) : null;
		syncLogUi();
	}
	const savedGameSnapshot = readSavedGameSnapshot();
	if (savedGameSnapshot) {
		openResumeGameOverlay(savedGameSnapshot);
	}
}

globalThis.poker = {
	init,
	get players() {
		return gameState.allPlayers;
	},
	get gameFinished() {
		return gameState.gameFinished;
	},
	get handInProgress() {
		return gameState.handInProgress;
	},
	get reveals() {
		return gameState.allPlayers.map((player) => ({
			name: player.name,
			reveals: player.stats.reveals,
		}));
	},
};

poker.init();

/* --------------------------------------------------------------------------------------------------
 * Service Worker configuration
 * - USE_SERVICE_WORKER: enable or disable SW for this project
 * - SERVICE_WORKER_VERSION: bump to force new SW and new cache
 * - AUTO_RELOAD_ON_SW_UPDATE: reload page once after an update
 -------------------------------------------------------------------------------------------------- */
const USE_SERVICE_WORKER = true;
const SERVICE_WORKER_VERSION = "2026-12-05-maroon-table-v1-single-user-v7";
const AUTO_RELOAD_ON_SW_UPDATE = true;

initServiceWorker({
	useServiceWorker: USE_SERVICE_WORKER,
	serviceWorkerVersion: SERVICE_WORKER_VERSION,
	autoReloadOnUpdate: AUTO_RELOAD_ON_SW_UPDATE,
});
