import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Home from "./pages/Home";
import Reels from "./pages/Reels";
import Summary from "./pages/Summary";
import Dashboard from "./pages/Dashboard";
import Avatar from "./pages/Avatar";
import Auth from "./pages/Auth";
import Feed from "./pages/Feed";
import Upload from "./pages/Upload";
import { isLoggedIn } from "./api";

// v2 pages (feed/upload) need an account; v1 demo pages stay open.
function RequireAuth({ children }) {
  return isLoggedIn() ? children : <Navigate to="/auth" replace />;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/auth" element={<Auth />} />
        <Route path="/feed" element={<RequireAuth><Feed /></RequireAuth>} />
        <Route path="/upload" element={<RequireAuth><Upload /></RequireAuth>} />
        <Route path="/reels" element={<Reels />} />
        <Route path="/summary" element={<Summary />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/avatar" element={<Avatar />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
