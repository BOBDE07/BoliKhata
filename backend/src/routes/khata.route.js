import { Router } from 'express';
import {
  getDashboard,
  parseVoice,
  confirmTransaction,
  undoTransaction,
} from '../controllers/khata.controller.js';

const khataRouter = Router();

khataRouter.get('/dashboard', getDashboard);
khataRouter.post('/voice/parse', parseVoice);
khataRouter.post('/transactions/confirm', confirmTransaction);
khataRouter.post('/transactions/:id/undo', undoTransaction);

export default khataRouter;