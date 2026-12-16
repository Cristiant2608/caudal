import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  DefaultTheme,
  CommonActions,
  TabActions,
  useNavigation,
  NavigationContainer,
  useNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  createBottomTabNavigator,
  BottomTabBarProps,
} from '@react-navigation/bottom-tabs';
import {
  Ionicons,
} from '@expo/vector-icons';
import {
  Platform,
  View,
  Pressable,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import translate from '../i18n/locale';
import { useThemeColors } from '../lib/common';

// Screens
import HomeScreen from '../components/Screens/HomeScreen';
import FiltersScreen from '../components/Screens/FiltersScreen';
import FilterScreen from '../components/Screens/FilterScreen';
import CredentialCreateScreen from '../components/Screens/CredentialCreateScreen';
import ChartScreen from '../components/Screens/ChartScreen';
import TransactionCreateScreen from '../components/Screens/TransactionCreateScreen';
import TransactionsScreen from '../components/Screens/TransactionsScreen';
import TransactionDetailScreen from '../components/Screens/TransactionDetailScreen';
import SettingsScreen from '../components/Screens/SettingsScreen';
import CredentialsScreen from '../components/Screens/CredentialsScreen';
import ColorSelectionScreen from '../components/Screens/ColorSelectionScreen';
import HouseholdSettingsScreen from '../components/Screens/HouseholdSettingsScreen';
import MonthlySummaryScreen from '../components/Screens/MonthlySummaryScreen';
import AutomationRulesScreen from '../components/Screens/AutomationRulesScreen';
import RecurringPaymentsScreen from '../components/Screens/RecurringPaymentsScreen';
import ReconciliationInboxScreen from '../components/Screens/ReconciliationInboxScreen';
import BudgetsAndGoalsScreen from '../components/Screens/BudgetsAndGoalsScreen';
import LiabilitiesHubScreen from '../components/Screens/LiabilitiesHubScreen';

// UI components
import NavigationHeader from '../components/UI/NavigationHeader';
import {
  AText,
} from '../components/UI/ALibrary';
import OfflineNotice from '../components/UI/OfflineNotice';
import ErrorBoundary from '../components/UI/ErrorBoundary';
import useQuickAccess from '../lib/use-quick-access';
import QuickAccessScreen from '../components/Screens/QuickAccessScreen';
import IntegrationsScreen from '../components/Screens/IntegrationsScreen';
import QuickExpenseScreen from '../components/Screens/QuickExpenseScreen';
import ExpenseTemplateScreen from '../components/Screens/ExpenseTemplateScreen';
import QuickSpeedDialFAB from '../components/UI/QuickSpeedDialFAB';

const Stack = createNativeStackNavigator();
const TransactionStack = createNativeStackNavigator();
const SettingStack = createNativeStackNavigator();
const ModalStack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

const TAB_BAR_HEIGHT = 60;
const PILL_INSET = 5;

function fireTabSelectionHaptic() {
  Haptics.selectionAsync().catch();
}

function ModernIOSFloatingTabBar({
  state,
  navigation,
  onOpenQuickPresets,
}: BottomTabBarProps & { onOpenQuickPresets: () => void }) {
  const { colors, colorScheme } = useThemeColors();
  const isDark = colorScheme === 'dark';
  const insets = useSafeAreaInsets();

  const [capsuleWidth, setCapsuleWidth] = useState(0);
  const tabCount = state.routes.length;
  const slotWidth = capsuleWidth > 0 && tabCount > 0 ? capsuleWidth / tabCount : 0;
  const pillWidth = Math.max(48, slotWidth - PILL_INSET * 2);

  const pillX = useSharedValue(PILL_INSET);
  const pillScaleX = useSharedValue(1);
  const isDragging = useSharedValue(false);
  const dragStartSlot = useSharedValue(state.index);
  const lastHoverSlot = useSharedValue(state.index);
  const addScale = useSharedValue(1);

  const selectTab = useCallback((slot: number) => {
    const route = state.routes[slot];
    if (!route) return;
    const isFocused = state.index === slot;
    const event = navigation.emit({
      type: 'tabPress',
      target: route.key,
      canPreventDefault: true,
    });
    if (!isFocused && !event.defaultPrevented) {
      Haptics.selectionAsync().catch();
      navigation.dispatch({
        ...TabActions.jumpTo(route.name),
        target: state.key,
      });
    }
  }, [state.routes, state.index, state.key, navigation]);

  useEffect(() => {
    if (slotWidth > 0 && !isDragging.get()) {
      const targetX = state.index * slotWidth + PILL_INSET;
      pillX.set(withSpring(targetX, {
        duration: 280,
        dampingRatio: 0.86,
        reduceMotion: ReduceMotion.System,
      }));
      lastHoverSlot.set(state.index);
    }
  }, [state.index, slotWidth]);

  const panGesture = useMemo(() => Gesture.Pan()
    .activeOffsetX([-8, 8])
    .failOffsetY([-18, 18])
    .onStart(() => {
      'worklet';

      if (slotWidth <= 0) return;
      isDragging.set(true);
      dragStartSlot.set(state.index);
      lastHoverSlot.set(state.index);
      pillScaleX.set(withTiming(1.06, { duration: 120, easing: Easing.bezier(0.23, 1, 0.32, 1) }));
    })
    .onUpdate((e) => {
      'worklet';

      if (slotWidth <= 0) return;
      const maxX = (tabCount - 1) * slotWidth + PILL_INSET;
      const baseX = dragStartSlot.get() * slotWidth + PILL_INSET;
      const nextX = Math.max(PILL_INSET, Math.min(maxX, baseX + e.translationX));
      pillX.set(nextX);

      const center = nextX + pillWidth / 2;
      const hover = Math.max(0, Math.min(tabCount - 1, Math.floor(center / slotWidth)));
      if (hover !== lastHoverSlot.get()) {
        lastHoverSlot.set(hover);
        scheduleOnRN(fireTabSelectionHaptic);
      }
    })
    .onEnd((e) => {
      'worklet';

      isDragging.set(false);
      pillScaleX.set(withSpring(1, { duration: 240, dampingRatio: 0.85, reduceMotion: ReduceMotion.System }));
      if (slotWidth <= 0) return;
      const center = pillX.get() + pillWidth / 2;
      let targetSlot = Math.max(0, Math.min(tabCount - 1, Math.floor(center / slotWidth)));
      if (e.velocityX > 450 && targetSlot < tabCount - 1) {
        targetSlot += 1;
      } else if (e.velocityX < -450 && targetSlot > 0) {
        targetSlot -= 1;
      }
      pillX.set(withSpring(targetSlot * slotWidth + PILL_INSET, {
        duration: 280,
        dampingRatio: 0.86,
        reduceMotion: ReduceMotion.System,
      }));
      scheduleOnRN(selectTab, targetSlot);
    })
    .onFinalize(() => {
      'worklet';

      if (isDragging.get()) {
        isDragging.set(false);
        pillScaleX.set(withSpring(1, { duration: 240, dampingRatio: 0.85, reduceMotion: ReduceMotion.System }));
        if (slotWidth > 0) {
          pillX.set(withSpring(state.index * slotWidth + PILL_INSET, {
            duration: 280,
            dampingRatio: 0.86,
            reduceMotion: ReduceMotion.System,
          }));
        }
      }
    }), [slotWidth, pillWidth, tabCount, state.index, selectTab]);

  const pillAnimatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: pillX.get() },
      { scaleX: pillScaleX.get() },
    ] as [{ translateX: number }, { scaleX: number }],
  }));

  const addAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: addScale.get() }],
  }));

  const bottomOffset = Platform.OS === 'ios' ? Math.max(insets.bottom - 8, 16) : 14;
  const scrimColor = colors.backgroundColor;

  const tabMeta = [
    {
      activeIcon: 'home',
      inactiveIcon: 'home-outline',
      label: translate('tab_home_short') || translate('navigation_home_tab'),
      testID: 'navigation_home_tab',
    },
    {
      activeIcon: 'stats-chart',
      inactiveIcon: 'stats-chart-outline',
      label: translate('tab_charts_short') || translate('navigation_chart_tab'),
      testID: 'navigation_chart_tab',
    },
    {
      activeIcon: 'receipt',
      inactiveIcon: 'receipt-outline',
      label: translate('tab_activity_short') || translate('navigation_transactions_tab'),
      testID: 'navigation_transactions_tab',
    },
    {
      activeIcon: 'settings',
      inactiveIcon: 'settings-outline',
      label: translate('tab_settings_short') || translate('navigation_settings_tab'),
      testID: 'navigation_settings_tab',
    },
  ] as const;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
      }}
    >
      {/* Degradado inferior sutil para que el contenido se difumine detrás de la barra */}
      <LinearGradient
        pointerEvents="none"
        colors={[
          isDark ? 'rgba(11, 12, 16, 0.0)' : 'rgba(246, 247, 249, 0.0)',
          isDark ? 'rgba(11, 12, 16, 0.88)' : 'rgba(246, 247, 249, 0.90)',
          scrimColor,
        ]}
        locations={[0, 0.55, 1]}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: bottomOffset + TAB_BAR_HEIGHT + 24,
        }}
      />

      {/* Contenedor flotante: Cápsula 4 tabs + Botón '+' independiente (iOS 26/27) */}
      <View
        pointerEvents="box-none"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          marginHorizontal: 16,
          marginBottom: bottomOffset,
        }}
      >
        {/* Cápsula de navegación */}
        <View
          style={{
            flex: 1,
            height: TAB_BAR_HEIGHT,
            borderRadius: TAB_BAR_HEIGHT / 2,
            borderCurve: 'continuous',
            shadowColor: '#000',
            shadowOffset: { width: 0, height: isDark ? 10 : 6 },
            shadowOpacity: isDark ? 0.42 : 0.10,
            shadowRadius: isDark ? 20 : 16,
            elevation: 10,
          }}
        >
          <GestureDetector gesture={panGesture}>
            <View
              onLayout={(e) => setCapsuleWidth(e.nativeEvent.layout.width)}
              style={{
                flex: 1,
                borderRadius: TAB_BAR_HEIGHT / 2,
                borderCurve: 'continuous',
                overflow: 'hidden',
                borderWidth: 1,
                borderColor: isDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(15, 23, 42, 0.08)',
                borderTopColor: isDark ? 'rgba(255, 255, 255, 0.20)' : 'rgba(255, 255, 255, 0.95)',
                backgroundColor: Platform.select({
                  ios: isDark ? 'rgba(22, 24, 31, 0.82)' : 'rgba(255, 255, 255, 0.84)',
                  android: colors.tileBackgroundColor,
                }),
              }}
            >
              {Platform.OS === 'ios' && (
                <BlurView
                  pointerEvents="none"
                  intensity={70}
                  tint={colorScheme}
                  style={StyleSheet.absoluteFill}
                />
              )}

              {/* Píldora activa sobria translúcida (UI thread) */}
              {slotWidth > 0 && (
                <Animated.View
                  pointerEvents="none"
                  style={[
                    {
                      position: 'absolute',
                      top: PILL_INSET,
                      left: 0,
                      width: pillWidth,
                      height: TAB_BAR_HEIGHT - PILL_INSET * 2,
                      borderRadius: (TAB_BAR_HEIGHT - PILL_INSET * 2) / 2,
                      borderCurve: 'continuous',
                      backgroundColor: isDark
                        ? 'rgba(255, 255, 255, 0.13)'
                        : 'rgba(15, 23, 42, 0.08)',
                      borderWidth: 0.5,
                      borderColor: isDark
                        ? 'rgba(255, 255, 255, 0.16)'
                        : 'rgba(15, 23, 42, 0.05)',
                    },
                    pillAnimatedStyle,
                  ]}
                />
              )}

              {/* 4 Pestañas contiguas */}
              <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
                {state.routes.map((route, index) => {
                  const isFocused = state.index === index;
                  const meta = tabMeta[index] || tabMeta[0];
                  const tintColor = isFocused
                    ? (isDark ? '#F8FAFC' : '#0F172A')
                    : (isDark ? '#94A3B8' : '#64748B');

                  return (
                    <Pressable
                      key={route.key}
                      testID={meta.testID}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: isFocused }}
                      accessibilityLabel={meta.label}
                      onPress={() => selectTab(index)}
                      style={{
                        flex: 1,
                        height: TAB_BAR_HEIGHT,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons
                        name={isFocused ? meta.activeIcon : meta.inactiveIcon}
                        size={20}
                        color={tintColor}
                      />
                      <AText
                        fontSize={10}
                        bold={isFocused}
                        color={tintColor}
                        numberOfLines={1}
                        style={{ marginTop: 2 }}
                      >
                        {meta.label}
                      </AText>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </GestureDetector>
        </View>

        {/* Botón '+' circular independiente (toque = nuevo movimiento, mantener = presets) */}
        <Animated.View
          style={[
            {
              width: TAB_BAR_HEIGHT,
              height: TAB_BAR_HEIGHT,
              borderRadius: TAB_BAR_HEIGHT / 2,
              shadowColor: colors.primary,
              shadowOffset: { width: 0, height: 6 },
              shadowOpacity: isDark ? 0.36 : 0.26,
              shadowRadius: 14,
              elevation: 10,
            },
            addAnimatedStyle,
          ]}
        >
          <Pressable
            testID="navigation_create_transaction"
            accessibilityRole="button"
            accessibilityLabel={translate('transaction_screen_title')}
            delayLongPress={320}
            onPressIn={() => {
              addScale.set(withTiming(0.93, { duration: 110, easing: Easing.bezier(0.23, 1, 0.32, 1) }));
            }}
            onPressOut={() => {
              addScale.set(withSpring(1, { duration: 240, dampingRatio: 0.8, reduceMotion: ReduceMotion.System }));
            }}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch();
              navigation.dispatch(CommonActions.navigate({ name: 'TransactionCreateScreen' }));
            }}
            onLongPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch();
              onOpenQuickPresets();
            }}
            style={{
              width: TAB_BAR_HEIGHT,
              height: TAB_BAR_HEIGHT,
              borderRadius: TAB_BAR_HEIGHT / 2,
              backgroundColor: colors.primary,
              justifyContent: 'center',
              alignItems: 'center',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(255, 255, 255, 0.22)' : 'rgba(255, 255, 255, 0.55)',
            }}
          >
            <Ionicons name="add" size={26} color={colors.primaryContrast || '#FFFFFF'} />
          </Pressable>
        </Animated.View>
      </View>
    </View>
  );
}

export function HeaderClose() {
  const navigation = useNavigation();

  return (
    <Pressable onPress={navigation.goBack}>
      <AText fontSize={16} bold>{translate('cancel')}</AText>
    </Pressable>
  );
}

function TransactionsStack() {
  const { colors, colorScheme } = useThemeColors();

  return (
    <TransactionStack.Navigator initialRouteName="TransactionsScreen">
      <TransactionStack.Screen
        name="TransactionsScreen"
        component={TransactionsScreen}
        initialParams={{ forceRefresh: false }}
        options={{
          headerShown: false,
        }}
      />
      <TransactionStack.Screen
        name="TransactionDetailScreen"
        component={TransactionDetailScreen}
        options={{
          headerShown: true,
          headerTitle: '',
          headerBackTitleVisible: true,
          headerBackTitle: translate('router_back_button'),
          headerBackTitleStyle: {
            fontFamily: 'Montserrat-Bold',
          },
          headerTransparent: Platform.select({ ios: true, android: false }),
          headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
          headerTintColor: colors.text,
          headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
          animation: Platform.select({ ios: 'default', android: 'slide_from_right' }),
        }}
      />
    </TransactionStack.Navigator>
  );
}

function SettingsStack() {
  const { colors, colorScheme } = useThemeColors();

  return (
    <SettingStack.Navigator initialRouteName="SettingsScreen">
      <SettingStack.Screen
        name="SettingsScreen"
        component={SettingsScreen}
        options={{
          headerTitle: translate('navigation_settings_tab'),
          headerLargeTitle: true,
          headerTransparent: Platform.select({ ios: true, android: false }),
          headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
          headerTintColor: colors.text,
          headerShadowVisible: true,
          headerTitleStyle: {
            fontFamily: 'Montserrat-Bold',
          },
          headerLargeTitleStyle: {
            fontFamily: 'Montserrat-Bold',
          },
        }}
      />
      <Stack.Screen
        name="SettingsColorSelectionScreen"
        component={ColorSelectionScreen}
        options={{
          headerShown: true,
          headerTitle: translate('configuration_theme_title'),
          headerShadowVisible: true,
          headerBackTitleVisible: true,
          headerBackTitle: translate('router_back_button'),
          headerBackTitleStyle: {
            fontFamily: 'Montserrat-Bold',
          },
          headerTransparent: Platform.select({ ios: true, android: false }),
          headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
          headerTintColor: colors.text,
          headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
        }}
      />
    </SettingStack.Navigator>
  );
}

function Home() {
  const { colors } = useThemeColors();
  const [presetsVisible, setPresetsVisible] = useState(false);

  return (
    <ErrorBoundary>
      <Tab.Navigator
        initialRouteName={translate('navigation_home_tab')}
        tabBar={(props) => (
          <ModernIOSFloatingTabBar
            state={props.state}
            descriptors={props.descriptors}
            navigation={props.navigation}
            insets={props.insets}
            onOpenQuickPresets={() => setPresetsVisible(true)}
          />
        )}
        screenOptions={{
          tabBarInactiveBackgroundColor: 'transparent',
          tabBarActiveBackgroundColor: 'transparent',
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.tabInactiveDarkLight,
          tabBarHideOnKeyboard: true,
          headerShown: false,
          tabBarShowLabel: true,
          tabBarStyle: {
            position: 'absolute',
            height: Platform.OS === 'ios' ? 96 : 76,
          },
        }}
      >
        <Tab.Screen
          name={translate('navigation_home_tab')}
          component={HomeScreen}
          options={{
            headerShown: true,
            // eslint-disable-next-line react/no-unstable-nested-components
            header: ({ navigation }) => <NavigationHeader navigation={navigation} />,
            headerTransparent: true,
            tabBarTestID: 'navigation_home_tab',
          }}
        />
        <Tab.Screen
          name={translate('navigation_chart_tab')}
          component={ChartScreen}
          options={{
            headerShown: true,
            // eslint-disable-next-line react/no-unstable-nested-components
            header: ({ navigation }) => <NavigationHeader navigation={navigation} />,
            headerTransparent: true,
            tabBarTestID: 'navigation_chart_tab',
          }}
        />
        <Tab.Screen
          name={translate('navigation_transactions_tab')}
          component={TransactionsStack}
          options={{
            title: translate('navigation_transactions_tab'),
            tabBarTestID: 'navigation_transactions_tab',
          }}
        />
        <Tab.Screen
          name={translate('navigation_settings_tab')}
          component={SettingsStack}
          options={{
            title: translate('navigation_settings_tab'),
            tabBarTestID: 'navigation_settings_tab',
          }}
        />
      </Tab.Navigator>
      <QuickSpeedDialFAB
        visible={presetsVisible}
        onClose={() => setPresetsVisible(false)}
      />
      <OfflineNotice />
    </ErrorBoundary>
  );
}

export default function Index() {
  const { colors, colorScheme } = useThemeColors();
  const navigationRef = useNavigationContainerRef();

  const quickAccessNavigation = useQuickAccess(navigationRef);

  return (
    <NavigationContainer
      onReady={quickAccessNavigation.onReady}
      onStateChange={quickAccessNavigation.onStateChange}
      theme={{
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          background: colors.backgroundColor,
        },
      }}
      ref={navigationRef}
    >
      <Stack.Navigator
        initialRouteName="credentials"
        screenOptions={{ headerShown: false }}
      >
        <Stack.Screen
          name="credentials"
          component={CredentialsScreen}
          options={{
            headerShown: true,
            headerTitle: 'Caudal',
            headerBackTitleVisible: false,
            headerLargeTitle: false,
            headerTransparent: Platform.select({ ios: true, android: false }),
            headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
            headerTintColor: colors.text,
            headerShadowVisible: true,
            headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            headerTitleStyle: {
              fontFamily: 'Montserrat-Bold',
            },
            headerLargeTitleStyle: {
              fontFamily: 'Montserrat-Bold',
            },
          }}
        />
        <Stack.Screen
          name="dashboard"
          component={Home}
        />
        <ModalStack.Group
          screenOptions={{
            headerShown: false,
            presentation: Platform.OS === 'ios' ? 'formSheet' : 'modal',
            animation: Platform.OS === 'ios' ? 'default' : 'slide_from_bottom',
            gestureEnabled: true,
          }}
        >
          <ModalStack.Screen
            name="QuickAccessScreen"
            component={QuickAccessScreen}
            options={{
              headerShown: true,
              headerTitle: translate('quick_access_title'),
              headerLeft: HeaderClose,
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="IntegrationsScreen"
            component={IntegrationsScreen}
            options={{
              headerShown: true,
              headerTitle: translate('integrations_title'),
              headerLeft: HeaderClose,
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="HouseholdSettingsScreen"
            component={HouseholdSettingsScreen}
            options={{
              headerShown: true,
              headerTitle: 'Fondo Común en Pareja',
              headerLeft: HeaderClose,
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="MonthlySummaryScreen"
            component={MonthlySummaryScreen}
            options={{
              headerShown: true,
              headerTitle: translate('monthly_summary_title'),
              headerLeft: HeaderClose,
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="AutomationRulesScreen"
            component={AutomationRulesScreen}
            options={{
              headerShown: true,
              headerTitle: translate('rules_screen_title'),
              headerLeft: HeaderClose,
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="RecurringPaymentsScreen"
            component={RecurringPaymentsScreen}
            options={{
              headerShown: true,
              headerTitle: 'Pagos Recurrentes',
              headerLeft: HeaderClose,
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="ReconciliationInboxScreen"
            component={ReconciliationInboxScreen}
            options={{
              headerShown: true,
              headerTitle: 'Conciliación y Duplicados',
              headerLeft: HeaderClose,
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="BudgetsAndGoalsScreen"
            component={BudgetsAndGoalsScreen}
            options={{
              headerShown: true,
              headerTitle: 'Presupuestos y Metas',
              headerLeft: HeaderClose,
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="LiabilitiesHubScreen"
            component={LiabilitiesHubScreen}
            options={{
              headerShown: true,
              headerTitle: 'Tarjetas y Deudas',
              headerLeft: HeaderClose,
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="ExpenseTemplateScreen"
            component={ExpenseTemplateScreen}
            options={{
              headerShown: true,
              headerTitle: translate('quick_access_templates'),
              headerLeft: HeaderClose,
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="QuickExpenseScreen"
            component={QuickExpenseScreen}
            options={{
              headerShown: true,
              headerTitle: translate('quick_access_new'),
              headerLeft: HeaderClose,
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="TransactionCreateScreen"
            component={TransactionCreateScreen}
            options={{
              headerShown: true,
              headerBackVisible: false,
              headerTitle: translate('transaction_screen_title'),
              headerLeft: HeaderClose,
              headerTitleAlign: 'center',
              headerShadowVisible: true,
              headerTitleStyle: {
                fontFamily: 'Montserrat-Bold',
              },
              headerTintColor: colors.text,
              headerTransparent: Platform.select({ ios: true, android: false }),
              headerBlurEffect: Platform.select({ ios: colorScheme === 'dark' ? 'dark' : 'light' }),
              headerStyle: Platform.select({ android: { backgroundColor: colors.tileBackgroundColor } }),
            }}
          />
          <ModalStack.Screen
            name="FiltersScreen"
            component={FiltersScreen}
            options={{ headerShown: false }}
          />
          <ModalStack.Screen
            name="FilterScreen"
            component={FilterScreen}
            options={{ headerShown: false }}
          />
          <ModalStack.Screen
            name="CredentialCreateScreen"
            component={CredentialCreateScreen}
            options={{
              headerShown: false,
            }}
          />
          <ModalStack.Screen
            name="CredentialsScreen"
            component={CredentialsScreen}
            options={{
              headerShown: false,
            }}
          />
        </ModalStack.Group>
      </Stack.Navigator>
    </NavigationContainer>
  );
}
