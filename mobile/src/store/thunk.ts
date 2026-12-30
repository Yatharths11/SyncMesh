import { createAsyncThunk } from '@reduxjs/toolkit';
import type { AppServices } from '../services';
import type { AppDispatch, RootState } from './index';

export const createAppThunk = createAsyncThunk.withTypes<{
  state: RootState;
  dispatch: AppDispatch;
  extra: AppServices;
  rejectValue: string;
}>();
