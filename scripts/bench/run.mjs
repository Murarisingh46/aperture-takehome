import {isolatedApp} from '../isolated-app.mjs';
import {seed} from './seed.mjs';
import {workload} from './workload.mjs';

await isolatedApp({database:'aperture_benchmark',prepare:seed,run:workload});
