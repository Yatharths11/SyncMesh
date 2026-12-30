import type { NativeStackScreenProps } from '@react-navigation/native-stack';

export type RootStackParamList = {
  Auth: undefined;
  Documents: undefined;
  Editor: { documentId: string; isNew?: boolean };
  Share: { documentId: string };
  Versions: { documentId: string };
  Sessions: undefined;
  Settings: undefined;
  Invite: { token: string };
};

export type ScreenProps<T extends keyof RootStackParamList> = NativeStackScreenProps<RootStackParamList, T>;
