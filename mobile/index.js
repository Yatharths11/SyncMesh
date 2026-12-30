/**
 * @format
 */
// Must run before anything touches Yjs: lib0 draws client ids from crypto.getRandomValues.
import 'react-native-get-random-values';
import { AppRegistry } from 'react-native';
import App from './src/App';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
