import { app } from './app.js';
import { config } from './config.js';

// Local only during development. Network access is set up at deployment.
app.listen(config.PORT, '127.0.0.1', () => console.log(`API on http://localhost:${config.PORT}`));
