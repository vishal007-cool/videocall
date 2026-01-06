import React, { useState, useEffect, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  signInWithCustomToken
} from 'firebase/auth';
import { 
  getFirestore, 
  doc, 
  setDoc, 
  getDoc, 
  collection, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  serverTimestamp,
  arrayUnion,
  query,
  where
} from 'firebase/firestore';
import { 
  Video, 
  VideoOff, 
  Mic, 
  MicOff, 
  Phone, 
  PhoneOff, 
  UserPlus, 
  Copy, 
  Check,
  User,
  Monitor,
  LogOut,
  Mail,
  Lock,
  Loader2,
  AlertCircle,
  UserCheck // Added missing import
} from 'lucide-react';

// --- YOUR FIREBASE CONFIGURATION ---
const firebaseConfig = {
  apiKey: "AIzaSyAAi4ZMaYrs0skxk17q2nJnPONSOXNxtBg",
  authDomain: "chating-app-8e76d.firebaseapp.com",
  projectId: "chating-app-8e76d",
  storageBucket: "chating-app-8e76d.firebasestorage.app",
  messagingSenderId: "191947733126",
  appId: "1:191947733126:web:eabb0ee1808831eec7f907",
  measurementId: "G-8FR7YW1FN9"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'chating-app-8e76d';

const servers = {
  iceServers: [
    { urls: ['stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] },
  ],
  iceCandidatePoolSize: 10,
};

const App = () => {
  // Auth State
  const [user, setUser] = useState(null);
  const [authMode, setAuthMode] = useState('login'); 
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // App State
  const [searchId, setSearchId] = useState('');
  const [friends, setFriends] = useState([]);
  const [onlineStatusMap, setOnlineStatusMap] = useState({});
  const [callStatus, setCallStatus] = useState('idle');
  const [activeCall, setActiveCall] = useState(null);
  const [isMicOn, setIsMicOn] = useState(true);
  const [isVideoOn, setIsVideoOn] = useState(true);
  const [copied, setCopied] = useState(false);
  const [friendError, setFriendError] = useState('');
  
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const pc = useRef(new RTCPeerConnection(servers));
  const localStream = useRef(null);
  const remoteStream = useRef(null);

  // --- Auth & Presence Listener ---
  useEffect(() => {
    const handleInitialAuth = async () => {
      if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
        try {
          await signInWithCustomToken(auth, __initial_auth_token);
        } catch (e) { console.error("Token auth failed", e); }
      }
    };
    handleInitialAuth();

    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        // Sync online status and basic profile to PUBLIC path
        // Guarded with try-catch and ensures user exists
        try {
          const userRef = doc(db, 'artifacts', appId, 'public', 'data', 'users', u.uid);
          await setDoc(userRef, {
            uid: u.uid,
            email: u.email,
            lastSeen: serverTimestamp(),
            isOnline: true
          }, { merge: true });
        } catch (e) {
          console.error("Presence sync failed:", e);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  // --- Data & Signaling Listeners ---
  useEffect(() => {
    if (!user) return;

    // Listen to user's friend list
    const userPublicDataRef = doc(db, 'artifacts', appId, 'public', 'data', 'userProfiles', user.uid);
    const unsubFriends = onSnapshot(userPublicDataRef, (docSnap) => {
      if (docSnap.exists()) {
        setFriends(docSnap.data().friends || []);
      }
    }, (err) => console.error("Friend listener error:", err));

    // Listen to all users to track online status
    const allUsersRef = collection(db, 'artifacts', appId, 'public', 'data', 'users');
    const unsubStatus = onSnapshot(allUsersRef, (snapshot) => {
      const statuses = {};
      snapshot.forEach(doc => { statuses[doc.id] = doc.data().isOnline; });
      setOnlineStatusMap(statuses);
    }, (err) => console.error("Status listener error:", err));

    // WebRTC Signaling
    const callsRef = collection(db, 'artifacts', appId, 'public', 'data', 'calls');
    const unsubCalls = onSnapshot(callsRef, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        const data = change.doc.data();
        if (change.type === 'added' && data.to === user.uid && data.status === 'pending') {
          setActiveCall({ id: change.doc.id, ...data });
          setCallStatus('incoming');
        }
        if (change.type === 'modified' && activeCall && change.doc.id === activeCall.id) {
          if (data.status === 'accepted') setCallStatus('active');
          if (data.status === 'rejected' || data.status === 'ended') endCall();
        }
      });
    }, (err) => console.error("Calls listener error:", err));

    return () => { unsubFriends(); unsubStatus(); unsubCalls(); };
  }, [user, activeCall]);

  // --- Auth Actions ---
  const handleAuth = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      if (authMode === 'signup') {
        const cred = await createUserWithEmailAndPassword(auth, email, password);
        // Initialize profile in public path so friends can "add back"
        await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'userProfiles', cred.user.uid), {
          friends: [],
          email: email,
          uid: cred.user.uid,
          createdAt: serverTimestamp()
        });
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (err) {
      console.error(err);
      let msg = err.code || "auth-error";
      if (msg.includes('email-already-in-use')) msg = "This email is already registered.";
      else if (msg.includes('weak-password')) msg = "Password should be at least 6 characters.";
      else if (msg.includes('invalid-email')) msg = "Please enter a valid email address.";
      else if (msg.includes('user-not-found') || msg.includes('wrong-password')) msg = "Invalid email or password.";
      else msg = err.message.replace('Firebase:', '');
      setAuthError(msg);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    if (user) {
      try {
        await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', user.uid), {
          isOnline: false,
          lastSeen: serverTimestamp()
        });
      } catch (e) { console.error("Logout status sync failed", e); }
      await signOut(auth);
    }
  };

  // --- Friend Actions ---
  const addFriend = async () => {
    if (!searchId || searchId.trim() === user.uid) {
      setFriendError("Cannot add yourself or invalid ID");
      return;
    }
    setFriendError('');
    try {
      const targetUser = await getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', searchId.trim()));
      if (!targetUser.exists()) {
        setFriendError("User not found. Ask them to sign in first.");
        return;
      }

      const myRef = doc(db, 'artifacts', appId, 'public', 'data', 'userProfiles', user.uid);
      await setDoc(myRef, { friends: arrayUnion(searchId.trim()) }, { merge: true });
      
      const theirRef = doc(db, 'artifacts', appId, 'public', 'data', 'userProfiles', searchId.trim());
      await setDoc(theirRef, { friends: arrayUnion(user.uid) }, { merge: true });
      
      setSearchId('');
    } catch (e) { 
      console.error(e);
      setFriendError("Failed to add friend. Try again."); 
    }
  };

  // --- WebRTC Core Logic ---
  const setupMedia = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      localStream.current = stream;
      if (localVideoRef.current) localVideoRef.current.srcObject = stream;
      stream.getTracks().forEach(track => pc.current.addTrack(track, stream));
      remoteStream.current = new MediaStream();
      pc.current.ontrack = (event) => {
        event.streams[0].getTracks().forEach(track => remoteStream.current.addTrack(track));
        if (remoteVideoRef.current) remoteVideoRef.current.srcObject = remoteStream.current;
      };
    } catch (e) { console.error("Camera error:", e); }
  };

  const startCall = async (otherId) => {
    setCallStatus('calling');
    await setupMedia();
    const callDoc = doc(collection(db, 'artifacts', appId, 'public', 'data', 'calls'));
    const offerCandidates = collection(db, 'artifacts', appId, 'public', 'data', 'calls', callDoc.id, 'offerCandidates');
    const answerCandidates = collection(db, 'artifacts', appId, 'public', 'data', 'calls', callDoc.id, 'answerCandidates');
    
    pc.current.onicecandidate = (e) => e.candidate && addDoc(offerCandidates, e.candidate.toJSON());
    
    const offerDescription = await pc.current.createOffer();
    await pc.current.setLocalDescription(offerDescription);
    
    await setDoc(callDoc, {
      from: user.uid,
      to: otherId,
      offer: { sdp: offerDescription.sdp, type: offerDescription.type },
      status: 'pending',
      createdAt: serverTimestamp()
    });

    setActiveCall({ id: callDoc.id, from: user.uid, to: otherId });

    onSnapshot(callDoc, (snap) => {
      const d = snap.data();
      if (!pc.current.currentRemoteDescription && d?.answer) {
        pc.current.setRemoteDescription(new RTCSessionDescription(d.answer));
      }
    });

    onSnapshot(answerCandidates, (snap) => {
      snap.docChanges().forEach(c => { if (c.type === 'added') pc.current.addIceCandidate(new RTCIceCandidate(c.doc.data())); });
    });
  };

  const acceptCall = async () => {
    await setupMedia();
    setCallStatus('active');
    const callDoc = doc(db, 'artifacts', appId, 'public', 'data', 'calls', activeCall.id);
    const answerCandidates = collection(db, 'artifacts', appId, 'public', 'data', 'calls', activeCall.id, 'answerCandidates');
    const offerCandidates = collection(db, 'artifacts', appId, 'public', 'data', 'calls', activeCall.id, 'offerCandidates');
    
    pc.current.onicecandidate = (e) => e.candidate && addDoc(answerCandidates, e.candidate.toJSON());
    
    const callData = (await getDoc(callDoc)).data();
    await pc.current.setRemoteDescription(new RTCSessionDescription(callData.offer));
    
    const answerDescription = await pc.current.createAnswer();
    await pc.current.setLocalDescription(answerDescription);
    
    await updateDoc(callDoc, { 
      answer: { type: answerDescription.type, sdp: answerDescription.sdp }, 
      status: 'accepted' 
    });

    onSnapshot(offerCandidates, (snap) => {
      snap.docChanges().forEach(c => { if (c.type === 'added') pc.current.addIceCandidate(new RTCIceCandidate(c.doc.data())); });
    });
  };

  const endCall = async () => {
    if (activeCall) {
      const callDoc = doc(db, 'artifacts', appId, 'public', 'data', 'calls', activeCall.id);
      await updateDoc(callDoc, { status: 'ended' }).catch(() => {});
    }
    localStream.current?.getTracks().forEach(t => t.stop());
    pc.current.close();
    pc.current = new RTCPeerConnection(servers);
    setCallStatus('idle');
    setActiveCall(null);
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-6 text-slate-100">
        <div className="w-full max-w-md bg-slate-900 rounded-3xl border border-slate-800 p-8 shadow-2xl">
          <div className="flex justify-center mb-6">
            <div className="w-16 h-16 bg-blue-600/20 rounded-2xl flex items-center justify-center">
              <Video className="w-10 h-10 text-blue-500" />
            </div>
          </div>
          <h2 className="text-3xl font-bold text-center mb-2">ConnectCall</h2>
          <p className="text-center text-slate-400 mb-8">
            {authMode === 'login' ? 'Welcome back! Sign in to call.' : 'Start high-quality calls with friends.'}
          </p>

          <form onSubmit={handleAuth} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-500 uppercase ml-1">Email</label>
              <div className="relative">
                <Mail className="absolute left-3 top-3 w-5 h-5 text-slate-500" />
                <input 
                  type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-11 pr-4 focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="email@example.com"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-500 uppercase ml-1">Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-3 w-5 h-5 text-slate-500" />
                <input 
                  type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
                  autoComplete={authMode === 'login' ? "current-password" : "new-password"}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl py-3 pl-11 pr-4 focus:ring-2 focus:ring-blue-500 outline-none transition-all"
                  placeholder="••••••••"
                />
              </div>
            </div>

            {authError && (
              <div className="flex items-center gap-2 text-sm text-red-400 bg-red-400/10 p-3 rounded-lg border border-red-400/20">
                <AlertCircle size={16} />
                <p>{authError}</p>
              </div>
            )}

            <button 
              type="submit" disabled={authLoading}
              className="w-full bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 py-3.5 rounded-xl font-bold shadow-lg shadow-blue-600/20 transition-all flex items-center justify-center gap-2"
            >
              {authLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : (authMode === 'login' ? 'Sign In' : 'Create Account')}
            </button>
          </form>

          <div className="mt-8 text-center text-slate-400 text-sm">
            {authMode === 'login' ? "New here?" : "Joined us before?"}
            <button 
              onClick={() => { setAuthMode(authMode === 'login' ? 'signup' : 'login'); setAuthError(''); }}
              className="ml-2 text-blue-400 font-bold hover:underline"
            >
              {authMode === 'login' ? 'Create Account' : 'Log In'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen bg-slate-950 text-slate-100 font-sans overflow-hidden">
      {/* Sidebar */}
      <div className="w-full max-w-xs bg-slate-900 border-r border-slate-800 flex flex-col shadow-2xl z-20">
        <div className="p-6 border-b border-slate-800">
          <div className="flex items-center justify-between mb-6">
            <h1 className="text-xl font-bold text-blue-400 flex items-center gap-2">
              <Video className="w-6 h-6" /> ConnectCall
            </h1>
            <button onClick={handleLogout} className="p-2 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-red-400 transition-colors">
              <LogOut size={18} />
            </button>
          </div>
          
          <div className="bg-slate-950 border border-slate-800 p-3 rounded-xl mb-6">
            <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest mb-1">Your Calling ID</p>
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono text-blue-300 truncate w-40">{user.uid}</span>
              <button onClick={() => { 
                navigator.clipboard.writeText(user.uid); 
                setCopied(true); setTimeout(() => setCopied(false), 2000); 
              }} className="text-slate-400 hover:text-white">
                {copied ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
              </button>
            </div>
            <p className="text-[10px] text-slate-500 mt-2 truncate italic opacity-60">{user.email}</p>
          </div>

          <div className="relative">
            <input 
              value={searchId}
              onChange={(e) => setSearchId(e.target.value)}
              placeholder="Paste Friend ID..."
              className="w-full bg-slate-950 border border-slate-800 rounded-xl py-2.5 px-4 text-xs focus:ring-1 focus:ring-blue-500 outline-none transition-all"
            />
            <button onClick={addFriend} className="absolute right-1.5 top-1.5 p-1.5 bg-blue-600 rounded-lg hover:bg-blue-500 shadow-lg">
              <UserPlus size={14} />
            </button>
            {friendError && <p className="text-[10px] text-red-400 mt-2 px-1">{friendError}</p>}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          <div className="flex items-center justify-between px-2 mb-2">
            <h2 className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">Friends</h2>
            <span className="text-[10px] bg-slate-800 text-slate-400 px-1.5 rounded-full">{friends.length}</span>
          </div>
          {friends.length === 0 ? (
            <div className="text-center py-12 px-4 opacity-30">
              <UserCheck size={32} className="mx-auto mb-2" />
              <p className="text-[10px]">Add friends to start calling</p>
            </div>
          ) : (
            friends.map(fid => (
              <div key={fid} className="flex items-center justify-between p-3 rounded-xl bg-slate-800/40 hover:bg-slate-800/80 border border-transparent hover:border-slate-700 transition-all group">
                <div className="flex items-center gap-3">
                  <div className="relative">
                    <div className="w-10 h-10 rounded-full bg-slate-700 flex items-center justify-center">
                      <User size={20} className="text-slate-400" />
                    </div>
                    <div className={`absolute bottom-0 right-0 w-3 h-3 rounded-full border-2 border-slate-900 ${onlineStatusMap[fid] ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]' : 'bg-slate-600'}`}></div>
                  </div>
                  <div className="overflow-hidden">
                    <p className="text-[10px] text-slate-500 font-mono truncate w-24">{fid}</p>
                  </div>
                </div>
                <button 
                  onClick={() => startCall(fid)} 
                  disabled={callStatus !== 'idle'} 
                  className="p-2.5 bg-blue-600 hover:bg-blue-500 rounded-full disabled:opacity-30 disabled:bg-slate-800 transition-all hover:scale-105 active:scale-95"
                >
                  <Phone size={16} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Main Viewport */}
      <div className="flex-1 flex flex-col relative bg-slate-950">
        <div className="flex-1 flex items-center justify-center relative overflow-hidden">
          {callStatus === 'active' ? (
            <video ref={remoteVideoRef} autoPlay playsInline className="w-full h-full object-cover" />
          ) : (
            <div className="text-center p-8">
              <div className="w-32 h-32 bg-slate-900 rounded-3xl flex items-center justify-center mx-auto mb-8 shadow-inner border border-slate-800">
                <Monitor className="text-slate-800 w-16 h-16" />
              </div>
              <h2 className="text-3xl font-bold mb-4 tracking-tight">Connect with anyone.</h2>
              <p className="text-slate-500 text-sm max-w-sm mx-auto leading-relaxed">
                Add friends via their unique ID to start high-quality peer-to-peer video calls.
              </p>
            </div>
          )}

          {/* Local Camera Overlay (PIP) */}
          <div className={`absolute bottom-28 right-8 w-48 h-64 bg-slate-900 rounded-3xl border-2 border-slate-800 shadow-2xl overflow-hidden transition-all duration-700 ease-in-out ${callStatus === 'idle' ? 'opacity-0 translate-y-20' : 'opacity-100'}`}>
            <video ref={localVideoRef} autoPlay muted playsInline className="w-full h-full object-cover scale-x-[-1]" />
            <div className="absolute top-2 left-2 px-2 py-0.5 bg-black/40 backdrop-blur-md rounded-md text-[8px] font-bold uppercase tracking-wider">You</div>
          </div>
        </div>

        {/* Incoming Call Overlay */}
        {callStatus === 'incoming' && (
          <div className="absolute inset-0 z-50 bg-slate-950/95 backdrop-blur-xl flex items-center justify-center p-6">
            <div className="bg-slate-900 p-10 rounded-[40px] border border-slate-800 max-w-sm w-full text-center shadow-[0_0_100px_rgba(59,130,246,0.1)]">
              <div className="w-24 h-24 bg-blue-500/10 rounded-full flex items-center justify-center mx-auto mb-8 relative">
                <Phone size={40} className="text-blue-400 animate-bounce" />
                <div className="absolute inset-0 border-4 border-blue-500/20 rounded-full animate-ping"></div>
              </div>
              <h3 className="text-3xl font-bold mb-2">Incoming Call</h3>
              <p className="text-slate-500 text-xs mb-10 font-mono tracking-widest uppercase opacity-60">ID: {activeCall?.from?.slice(0, 12)}...</p>
              <div className="flex gap-4">
                <button 
                  onClick={() => { updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'calls', activeCall.id), { status: 'rejected' }); setCallStatus('idle'); }} 
                  className="flex-1 py-5 bg-slate-800 hover:bg-slate-700 rounded-3xl font-bold transition-all"
                >
                  Decline
                </button>
                <button 
                  onClick={acceptCall} 
                  className="flex-1 py-5 bg-green-600 hover:bg-green-500 rounded-3xl font-bold shadow-xl shadow-green-600/30 transition-all"
                >
                  Accept
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Control Bar */}
        {callStatus !== 'idle' && (
          <div className="h-28 flex items-center justify-center gap-8 bg-slate-900/40 backdrop-blur-2xl border-t border-white/5 z-10 px-6">
            <button 
              onClick={() => { const t = localStream.current.getAudioTracks()[0]; t.enabled = !t.enabled; setIsMicOn(t.enabled); }} 
              className={`p-5 rounded-3xl transition-all shadow-xl ${isMicOn ? 'bg-slate-800 hover:bg-slate-700' : 'bg-red-500'}`}
            >
              {isMicOn ? <Mic size={24} /> : <MicOff size={24} />}
            </button>
            
            <button 
              onClick={endCall} 
              className="p-6 rounded-[2.5rem] bg-red-600 hover:bg-red-500 transition-all transform hover:scale-110 active:scale-95 shadow-2xl shadow-red-600/40"
            >
              <PhoneOff size={32} className="rotate-[135deg]" />
            </button>

            <button 
              onClick={() => { const t = localStream.current.getVideoTracks()[0]; t.enabled = !t.enabled; setIsVideoOn(t.enabled); }} 
              className={`p-5 rounded-3xl transition-all shadow-xl ${isVideoOn ? 'bg-slate-800 hover:bg-slate-700' : 'bg-red-500'}`}
            >
              {isVideoOn ? <Video size={24} /> : <VideoOff size={24} />}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default App;