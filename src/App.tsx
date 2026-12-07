import './styles/app.scss';

import { BottomTabBar } from './components/BottomTabBar';
import { ForwardPostSheet } from './components/ForwardPostSheet';
import { HeaderBar } from './components/HeaderBar';
import {
  CreateAccountScreen,
  ForgotPasswordScreen,
  LoginScreen,
  ProfileScreen,
} from './screens/AuthScreens';
import { ChatScreen } from './screens/ChatScreen';
import { HomeScreen } from './screens/HomeScreen';
import { AboutScreen, NewPostScreen } from './screens/NewPostAndAboutScreens';
import { PostDetailScreen } from './screens/PostDetailScreen';
import { AppProvider, useApp } from './store/AppContext';

function AppShell() {
  const { theme, route, isChatThreadActive, safeAreaTop, safeAreaBottom } = useApp();

  const renderScreen = () => {
    switch (route.name) {
      case 'home':
        return <HomeScreen />;
      case 'post-detail':
        return (
          <PostDetailScreen
            slugOrTitle={route.slugOrTitle}
            initialPost={route.initialPost}
            highlightCommentId={route.highlightCommentId}
          />
        );
      case 'chat':
        return <ChatScreen initialConversationId={route.conversationId} />;
      case 'write':
        return <NewPostScreen />;
      case 'about':
        return <AboutScreen />;
      case 'login':
        return <LoginScreen />;
      case 'register':
        return <CreateAccountScreen />;
      case 'forgot-password':
        return <ForgotPasswordScreen />;
      case 'profile':
        return <ProfileScreen />;
    }
  };

  const hideShellChrome = route.name === 'chat' && isChatThreadActive;
  const safeTopPx = Math.max(0, Number.isFinite(safeAreaTop) ? safeAreaTop : 0);
  const safeBottomPx = Math.max(0, Number.isFinite(safeAreaBottom) ? safeAreaBottom : 0);
  const shellStyle = `--safe-top:${safeTopPx}px;--safe-bottom:${safeBottomPx}px;`;

  return (
    <view
      className={theme === 'dark' ? 'app-shell theme-dark' : 'app-shell theme-light'}
      style={shellStyle}
    >
      {!hideShellChrome && <HeaderBar />}
      <view className="app-main">{renderScreen()}</view>
      <ForwardPostSheet />
      {!hideShellChrome && <BottomTabBar />}
    </view>
  );
}

export function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

export default App;
