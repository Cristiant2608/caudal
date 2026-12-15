import { Action } from 'expo-quick-actions';

export type CaudalQuickAction = Action & {
    params: {
        href: string;
    };
};
