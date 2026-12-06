import {displayTarget, personalTarget} from './connection.js';
try { displayTarget(personalTarget()); }
catch (error) { console.error((error as Error).message);process.exitCode=1; }
