import { app } from './app.js';
import { config } from './config.js';
import { checkPending } from './payments.js';

// Local only during development. Network access is set up at deployment.
app.listen(config.PORT, '127.0.0.1', () => console.log(`API on http://localhost:${config.PORT}`));

// Confirms Paystack payments even if nobody is watching the screen.
setInterval(() => checkPending().catch((err) => console.error(err.message)), 60_000);
