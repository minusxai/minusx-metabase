import React, { useState, useRef, useEffect } from 'react';
import { Button, Input, Box, VStack, Image, CloseButton, HStack, Text, Progress, Badge } from '@chakra-ui/react';
import { Select, CreatableSelect } from "chakra-react-select";
import { login } from '../../state/auth/reducer'
import { dispatch, logoutState, resetState } from '../../state/dispatch'
import {auth, auth as authModule} from '../../app/api'
import logo from '../../assets/img/logo.svg'
import { BsLightbulbFill, BsArrowRight } from "react-icons/bs";
import { getPlatformShortcut } from '../../helpers/platformCustomization'
import { captureEvent, GLOBAL_EVENTS } from '../../tracking';
import { capture } from '../../helpers/screenCapture/extensionCapture';
import { TelemetryToggle } from '../devtools/Settings';
import { getParsedIframeInfo } from '../../helpers/origin';
import { toast } from '../../app/toast';
import { get } from 'lodash';
import { getMXToken, setMinusxMode } from '../../app/rpc';
import { store } from '../../state/store';
import { createSignInAttempt } from '../../app/api/signInAttempt';
import { getApp } from '../../helpers/app';
import { Markdown } from './Markdown';
import { setCurrentEmail } from '../../state/settings/reducer';


const useAppStore = getApp().useStore()


interface HighlightItem {
  content: React.ReactNode;
  top: string;
  arrow: boolean;
  duration?: number;
}

const FeatureHighlightBubble = ({items}: {items: HighlightItem[]}) => {
  const [isVisibile, setIsVisible] = useState(true)
  const [hintIdx, setHintIdx] = useState(0)
  const numHints = items.length
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setProgress((prevProgress) => {
        if (prevProgress >= 100) {
          handleNext();
          return 0;
        }
        return prevProgress + 0.5;
      });
    }, items[hintIdx].duration || 50);

    return () => clearInterval(timer);
  }, [hintIdx]);

  const handleNext = () => {
    setHintIdx((hintIdx + 1) % numHints)
    setProgress(0);
  };
  
  return (
    isVisibile && <Box position="relative"
      top={items[hintIdx].top} aria-label='login-highlights'
      >
      {
        items[hintIdx].arrow && 
        <Box
          position="absolute"
          left="-10px"
          top="20%"
          transform="translateY(-50%)"
          width="0"
          height="0"
          borderTop="10px solid transparent"
          borderBottom="10px solid transparent"
          borderRight="10px solid"
          borderRightColor={"minusxGreen.600"}
        />
      }
      
      <VStack
        borderRadius="md"
        p={2}
        mr={2}
        position="relative"
        alignItems="flex-start"
        bg={"minusxBW.200"}
        border={"2px solid"}
        borderColor={"minusxGreen.600"}
        // color={"white"}
        // border={"1px solid"}
      >
        <CloseButton
          position="absolute"
          right={2}
          top={2}
          size="sm"
          onClick={() => setIsVisible(false)}
          color={'minusxGreen.600'}
        />        
        {items[hintIdx].content}
        <HStack fontSize={"xs"} fontWeight={"bold"} alignItems={"center"} color={"minusxGreen.600"} width={"100%"} justifyContent={"space-between"}>
          <HStack fontSize={"xs"} fontWeight={"bold"} alignItems={"center"} color={"minusxGreen.600"}>
            <BsLightbulbFill/><Box>Pro Tip {hintIdx + 1}/{numHints}</Box>
          </HStack>
          <Button onClick={handleNext} variant="ghost" aria-label="Next" rightIcon={<BsArrowRight />} size="sm" fontWeight="bold">Next</Button>
        </HStack>
        <Progress
            value={progress}
            width="100%"
            height={1}
            position={"absolute"}
            left={0}
            bottom={0}
            borderRadius={5}
            colorScheme="minusxGreen"
            size="sm"
          />
        </VStack>
      
    </Box>
  );
};

function shuffle(array: Array<any>) {
  let currentIndex = array.length;

  // While there remain elements to shuffle...
  while (currentIndex != 0) {

    // Pick a remaining element...
    let randomIndex = Math.floor(Math.random() * currentIndex);
    currentIndex--;

    // And swap it with the current element.
    [array[currentIndex], array[randomIndex]] = [
      array[randomIndex], array[currentIndex]];
  }
}


const defaultDiscoverySources = [
  {
    label: "Instagram",
    value: "Instagram",
  },
  {
    label: "LinkedIn",
    value: "LinkedIn",
  },
  {
    label: "Twitter",
    value: "Twitter",
  },
  {
    label: "Google",
    value: "Google",
  },
  {
    label: "YouTube",
    value: "YouTube",
  },
  {
    label: "Friends/Colleagues",
    value: "Friends/Colleagues",
  },
]

shuffle(defaultDiscoverySources)

const Auth = () => {
 
  const [attempt] = useState(() => createSignInAttempt(() => store.getState().auth))
  React.useLayoutEffect(() => attempt.cancel, [attempt])
  const discoveryRef = useRef(null)
  const [email, setEmail] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [challenge, setChallenge] = useState<{ token: string; owner: ReturnType<typeof store.getState>['auth'] }>();
  const [isFirstTimeUser, setIsFirstTimeUser] = useState(false);
  const [otp, setOTP] = useState("");
  const [discoverySource, setDiscoverySource] = useState("");
  const isOTPMode = Boolean(challenge)
  // const helperMessage = useAppStore((state) => state.helperMessage)?.split('---')[1] || "Welcome to MinusX! You can ask us anything related to your data, and our agents will take care of the rest!"
  const helperMessage = `Login to start talking to your dashboards, writing complex queries in minutes, and asking deeper questions about your business.


  ![img](https://minusx.ai/app_assets/tutorial.gif)`
  const isEmbedded = getParsedIframeInfo().isEmbedded as unknown === 'true'
  

  useEffect(() => {
    if (!isEmbedded){
        setMinusxMode('open-sidepanel')
    }
  }, [])
  const handleVerifyOtp = () => {
    if (!challenge || challenge.owner !== store.getState().auth) return
    if (!otp) {
      return toast({
        title: 'Invalid code',
        description: "Please enter a valid code",
        status: 'warning',
        duration: 5000,
        isClosable: true,
        position: 'bottom-right',
      })
    }
    if (isFirstTimeUser && !discoverySource) {
      if (discoveryRef && discoveryRef.current) {
        discoveryRef.current.focus()
      }
      return toast({
        title: 'Please fill all the fields',
        description: "Please tell us how you found us!",
        status: 'warning',
        duration: 5000,
        isClosable: true,
        position: 'bottom-right',
      })
    }
    if (discoverySource) {
      captureEvent(GLOBAL_EVENTS.user_discovery_source, { email, discoverySource })
    }
    captureEvent(GLOBAL_EVENTS.otp_attempted, { email })
    const request = attempt.begin()
    authModule.login(challenge.token, otp, challenge.owner.session_jwt, isFirstTimeUser ? discoverySource : undefined, request.signal).then(({ session_jwt, profile_id, email, is_new_user }) => {
      if (!request.isCurrent()) return
      dispatch(login({
          session_jwt,
          profile_id,
          email,
      }))
      dispatch(setCurrentEmail(email))
      if (is_new_user) {
        captureEvent(GLOBAL_EVENTS.user_signup, { email, profile_id, discoverySource })
      } else {
        captureEvent(GLOBAL_EVENTS.user_login, { email, profile_id })
      }
      captureEvent(GLOBAL_EVENTS.otp_success, { email, is_new_user })
    }).catch(() => {
      if (!request.isCurrent()) return
      toast({ title: 'Invalid Code', description: 'Please try again', status: 'error', duration: 5000, isClosable: true, position: 'bottom-right' })
      captureEvent(GLOBAL_EVENTS.otp_failed, { email })
    })
  }
  const otpInputRef = useRef<HTMLInputElement>(null);

  const handleSignin = async () => {
    if (isProcessing || isOTPMode || !isValidEmail(email)) return
    const request = attempt.begin()
    const owner = store.getState().auth
    setIsProcessing(true)
    captureEvent(GLOBAL_EVENTS.email_entered, { email })
    const timeout = setTimeout(() => {
      if (!request.isCurrent()) return
      attempt.cancel()
      setIsProcessing(false)
      toast({ title: 'Email sending failed', description: 'Please try again', status: 'error', duration: 5000, isClosable: true, position: 'bottom-right' })
    }, 5000)
    try {
      const { auth_jwt, first } = await authModule.verifyEmail(email, request.signal)
      if (!request.isCurrent()) return
      setChallenge({ token: auth_jwt, owner })
      setIsFirstTimeUser(first)
      captureEvent(GLOBAL_EVENTS.otp_received, { email })
    } catch {
      if (!request.isCurrent()) return
      toast({ title: 'Error verifying email', description: 'Please try again', status: 'error', duration: 5000, isClosable: true, position: 'bottom-right' })
      captureEvent(GLOBAL_EVENTS.otp_sending_failed, { email })
    } finally {
      clearTimeout(timeout)
      if (request.isCurrent()) setIsProcessing(false)
    }
  }

  useEffect(() => { if (challenge) otpInputRef.current?.focus() }, [challenge])

  const resetLogin = () => {
    attempt.cancel()
    captureEvent(GLOBAL_EVENTS.email_reset, { email })
    setChallenge(undefined)
    setOTP("")
    setDiscoverySource("")
    setIsFirstTimeUser(false)
    setIsProcessing(false)
  }

  function isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  const hints = [
    {
      content: (
        <>
          <Box fontWeight="bold" color={'minusxGreen.600'}>Welcome to MinusX AI</Box>
          <VStack>
            <Markdown content={helperMessage}/>
          </VStack>
        </>
      ),
      top: "10%",
      arrow: false,
      duration: 200,
    },
    {
      content: (
        <>
          <Box fontWeight="bold" color={'minusxGreen.600'}>Telemetry & Activity</Box>
          <VStack>
            <TelemetryToggle color="minusxBW.50"/>
            <HStack>
              <Text>We recommend keeping this on. You can always toggle it in the settings page.</Text>
            </HStack>
          </VStack>
        </>
      ),
      top: "10%",
      arrow: false,
        duration: 50,
    },
    {
      content: (
        <>
          <Box fontWeight="bold" color={'minusxGreen.600'}>Toggle MinusX</Box>
          <VStack spacing={2}>
            <HStack>
              <Text>Click the <Text as="span" color="minusxGreen.600" fontWeight="bold">MinusX logo</Text>, or hit <Text color="minusxGreen.600" fontWeight="bold" as="span">{getPlatformShortcut()}</Text> to toggle the MinusX sidebar.</Text>
            </HStack>
          </VStack>
        </>
      ),
      top: "10%",
      arrow: true,
        duration: 50,
    }
  ];
  const width = getParsedIframeInfo().width

  return (
    <Box p={5} maxW="md" mx="auto" width={`${width}px`} height={"100%"} backgroundColor={"minusxBW.200"}
    borderWidth={1.5} borderLeftColor={"minusxBW.500"}>
      <Image src={logo} alt="MinusX" maxWidth='150px'/>
      {isEmbedded && <Text>Logging you in...</Text>}
      <VStack spacing={4} mt={5} position={"relative"} aria-label='login-form'>
        <Input
          type="email"
          placeholder="Enter work email ID"
          aria-label="Enter work email ID"
          value={email}
          disabled={isEmbedded ? true : isOTPMode ? true : false}
          onChange={(e) => { attempt.cancel(); setIsProcessing(false); setEmail(e.target.value.toLowerCase()) }}
          // just trigger the handleSignin function when enter is pressed in this input as well
          onKeyUp={(e) => {
            if (e.key === 'Enter') {
              handleSignin()
            }
          }}
          borderColor={"minusxBW.600"}
        />
        <Button colorScheme="minusxGreen" onClick={isOTPMode ? resetLogin : handleSignin} width="100%" aria-label={isOTPMode ? "Change Email" : "Sign in / Sign up"} isDisabled={!isValidEmail(email) || isProcessing}>
          {isOTPMode ? "Change Email" : isProcessing ? "Sending email" : "Sign in / Sign up"}
        </Button>
        {!isOTPMode && <Text textAlign={"center"} fontSize={"xs"} color={"minusxBW.900"}>We'll send you a code to verify your email address. We promise you'll start using MinusX in {"<"}30 secs!</Text>}
        {isOTPMode  && (
          <>
            <Input
              type="text"
              placeholder="Enter Code"
              aria-label="Enter Code"
              value={otp}
              onChange={(e) => { attempt.cancel(); setOTP(e.target.value) }}
              ref={otpInputRef}
              // trigger the handleVerifyOtp function when enter is pressed in this input
              onKeyUp={(e) => {
                if (e.key === 'Enter') {
                  handleVerifyOtp()
                }
              }}
              borderColor={"minusxBW.600"}
            />
            { isFirstTimeUser ?
            <>
            Please tell us how you found us :)
            <CreatableSelect
              chakraStyles={{container: (base) => ({...base, width: "100%"})}}
              ref={discoveryRef}
              tagColorScheme="purple"
              placeholder="How did you find us?"
              onChange={(option) => { attempt.cancel(); setDiscoverySource(get(option, 'value', '')) }}
              options={defaultDiscoverySources}
            />
            </> : null
            }
            <Button colorScheme="minusxBW" variant="outline" onClick={handleVerifyOtp} width="100%" aria-label="Verify Code">
              Verify Code
            </Button>
          </>
        )}
      </VStack>
      <FeatureHighlightBubble items={hints}/>
    </Box>
  );
};

export default Auth;
