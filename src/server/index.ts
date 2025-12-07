const HOST_ACTIVE_THRESHOLD_MS = 1000;
const HOST_LOCK_TIMEOUT_MS = 5000;

let currentHosting: number | null = null;
let hostReleaseCallbacks: (() => void)[] = [];
let hostLockTimer: NodeJS.Timeout | null = null;

const toNumber = (value: unknown): number | null => {
	if (typeof value === 'number') 
		return Number.isFinite(value) ? value : null;

  	if (typeof value === 'string') {
		const parsed = parseInt(value, 10);
		return Number.isFinite(parsed) ? parsed : null;
  	}

  	return null;
};

const clearHostLockTimer = (): void => {
	if (!hostLockTimer) 
		return;

	clearTimeout(hostLockTimer);
	hostLockTimer = null;
};

const releaseHostLock = (): void => {
  	clearHostLockTimer();

  	const callbacks = hostReleaseCallbacks;
  	hostReleaseCallbacks = [];
  	currentHosting = null;

  	callbacks.forEach((cb) => cb());
};

const dropPlayer = (playerId: number | null, reason: string): void => {
  if (playerId === null) 
	return;

  	try {
		const playerName = GetPlayerName(String(playerId));

		if (playerName !== null) {
	  		console.warn('Dropping player ' + playerId + ' (' + playerName + '): ' + reason);
	  		DropPlayer(String(playerId), reason);
		}
  	} catch (error) {
		console.warn('Failed to drop player ' + playerId + ': ' + String(error));
  	}
};

const isPlayerReachable = (playerId: number | null, thresholdMs: number): boolean => {
  	if (playerId === null) 
		return false;

  	try {
		const playerName = GetPlayerName(String(playerId));

		if (!playerName) 
			return false;

		const lastMsg = GetPlayerLastMsg(String(playerId));
		if (typeof lastMsg !== 'number') 
			return false;

		return lastMsg < thresholdMs;
  	} catch {
		return false;
  	}
};

const startHostLockTimer = (playerId: number): void => {
  	clearHostLockTimer();

  	hostLockTimer = setTimeout(() => {
		if (currentHosting !== playerId) 
			return;

		console.warn('Host lock timed out for player ' + playerId + ' after ' + HOST_LOCK_TIMEOUT_MS + 'ms');
		dropPlayer(playerId, 'Host lock timeout (no confirmation within ' + HOST_LOCK_TIMEOUT_MS + 'ms)');
		releaseHostLock();
  	}, HOST_LOCK_TIMEOUT_MS);
};

AddEventHandler('hostingSession', () => {
  	const playerId = toNumber(source as string | number);
  
	if (playerId === null) {
		console.warn('Invalid source for hostingSession event');
		return;
  	}

  	if (currentHosting !== null) {
		TriggerClientEvent('sessionHostResult', playerId, 'wait');

		hostReleaseCallbacks.push(() => {
	  		TriggerClientEvent('sessionHostResult', playerId, 'free');
		});

		return;
  	}

  	const hostId = toNumber(GetHostId());

  	if (hostId !== null && hostId !== playerId) {
		if (isPlayerReachable(hostId, HOST_ACTIVE_THRESHOLD_MS)) {
	  		console.warn('Host conflict: player ' + playerId + ' attempted to host while player ' + hostId + ' is active');
	  		TriggerClientEvent('sessionHostResult', playerId, 'conflict');
	  		return;
		}

		console.warn('Clearing unreachable host ' + hostId + ' while processing host request from ' + playerId);
		dropPlayer(hostId, 'Unreachable host (conflict detected, lock cleared)');
		releaseHostLock();
  	}

  	hostReleaseCallbacks = [];
  	currentHosting = playerId;

  	TriggerClientEvent('sessionHostResult', playerId, 'go');

  	startHostLockTimer(playerId);
});

AddEventHandler('hostedSession', () => {
  	const playerId = toNumber(source as string | number);
  	
	if (playerId === null) {
		console.warn('Invalid source for hostedSession event');
		return;
  	}

  	if (currentHosting !== playerId) {
		console.warn('Player ' + playerId + ' attempted to release host lock without owning it (current host: ' + currentHosting + ')');
		dropPlayer(playerId, 'Invalid host lock release attempt (not the lock owner)');
		return;
  	}

	releaseHostLock();
});

EnableEnhancedHostSupport(true);